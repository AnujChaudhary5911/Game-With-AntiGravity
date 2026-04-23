/* ── game.js — Client-side multiplayer logic ── */

function initGame() {
  const socket = io();

  const ROOM_ID    = window.ROOM_ID;
  const PLAYER_NAME = window.PLAYER_NAME;

  // Screens
  const waitingScreen = document.getElementById('waitingScreen');
  const gameScreen    = document.getElementById('gameScreen');
  const resultModal   = document.getElementById('resultModal');

  // Status
  const statusDot  = document.getElementById('statusDot');
  const statusText = document.getElementById('statusText');

  // Scores
  const numX    = document.getElementById('numX');
  const numO    = document.getElementById('numO');
  const numDraw = document.getElementById('numDraw');
  const nameX   = document.getElementById('nameX');
  const nameO   = document.getElementById('nameO');
  const scoreX  = document.getElementById('scoreX');
  const scoreO  = document.getElementById('scoreO');

  // Board cells
  const cells = Array.from(document.querySelectorAll('.cell'));

  // Result modal
  const resultEmoji  = document.getElementById('resultEmoji');
  const resultTitle  = document.getElementById('resultTitle');
  const resultSub    = document.getElementById('resultSub');
  const rematchBtn   = document.getElementById('rematchBtn');

  // Copy button
  const copyBtn  = document.getElementById('copyBtn');
  const copyHint = document.getElementById('copyHint');

  let mySymbol    = null;
  let myName      = PLAYER_NAME;
  let opponentName = 'Opponent';
  let currentTurn = 'X';
  let gameActive  = false;
  let boardState  = Array(9).fill(null);

  // ── Copy Room Code ────────────────────────────────────
  if (copyBtn) {
    copyBtn.addEventListener('click', () => {
      navigator.clipboard.writeText(ROOM_ID).then(() => {
        copyHint.textContent = '✅ Copied!';
        setTimeout(() => { copyHint.textContent = ''; }, 2000);
      });
    });
  }

  // ── Emit join/create based on sessionStorage flag ────
  // The lobby sets sessionStorage before redirecting so we know
  // whether this player is the creator (P1/X) or joiner (P2/O).
  const isCreator = sessionStorage.getItem('xo_creator_' + ROOM_ID) === '1';

  if (isCreator) {
    // Creator: createRoom was already done from lobby socket,
    // but socket reconnected on new page — re-create with same playerName
    socket.emit('createRoom', { playerName: PLAYER_NAME });
  } else {
    // Joiner or reconnect
    socket.emit('joinRoom', { roomId: ROOM_ID, playerName: PLAYER_NAME });
  }

  // ── Socket Events ─────────────────────────────────────

  socket.on('roomCreated', ({ roomId, symbol, playerName }) => {
    mySymbol = symbol;
    myName   = playerName;
    // Show waiting screen with room code
    showScreen('waiting');
    setStatus('Waiting for opponent...', '');
  });

  socket.on('joinedRoom', ({ roomId, symbol, playerName, opponentName: opp }) => {
    mySymbol    = symbol;
    myName      = playerName;
    opponentName = opp;
    setStatus('Connected! Game starting...', 'connected');
  });

  socket.on('joinError', (msg) => {
    // Redirect back with error — room might be full or not found
    alert(msg + '\n\nRedirecting to lobby...');
    window.location.href = '/';
  });

  socket.on('opponentJoined', ({ opponentName: opp }) => {
    opponentName = opp;
    setStatus(`${opp} joined! Starting...`, 'connected');
  });

  socket.on('gameStart', ({ board, currentTurn: turn, players }) => {
    boardState  = board;
    currentTurn = turn;
    gameActive  = true;

    // Set names in scoreboard
    const xPlayer = players.find(p => p.symbol === 'X');
    const oPlayer = players.find(p => p.symbol === 'O');
    if (xPlayer) nameX.textContent = truncate(xPlayer.name, 8);
    if (oPlayer) nameO.textContent = truncate(oPlayer.name, 8);

    renderBoard(board, []);
    showScreen('game');
    updateTurnUI(turn);
  });

  socket.on('boardUpdate', ({ board, currentTurn: turn, lastMove }) => {
    boardState  = board;
    currentTurn = turn;
    renderBoard(board, [], lastMove);
    updateTurnUI(turn);
    resultModal.classList.add('hidden');
  });

  socket.on('gameOver', ({ board, winner, winLine, scores, players }) => {
    boardState = board;
    gameActive = false;
    renderBoard(board, winLine);

    // Update scores
    numX.textContent    = scores.X;
    numO.textContent    = scores.O;
    numDraw.textContent = scores.draws;

    // Show result
    setTimeout(() => showResult(winner, players), 600);
  });

  socket.on('rematch', ({ board, currentTurn: turn }) => {
    boardState  = board;
    currentTurn = turn;
    gameActive  = true;
    renderBoard(board, []);
    updateTurnUI(turn);
    resultModal.classList.add('hidden');
  });

  socket.on('opponentLeft', ({ message }) => {
    gameActive = false;
    setStatus('⚠️ ' + message, '');
    resultEmoji.textContent = '😢';
    resultTitle.textContent = 'Opponent Left';
    resultSub.textContent   = message;
    rematchBtn.style.display = 'none';
    resultModal.classList.remove('hidden');
  });

  // ── Cell Click ────────────────────────────────────────
  cells.forEach(cell => {
    cell.addEventListener('click', () => {
      if (!gameActive) return;
      if (currentTurn !== mySymbol) return;
      const idx = parseInt(cell.dataset.index);
      if (boardState[idx] !== null) return;
      socket.emit('makeMove', { index: idx });
    });
  });

  // ── Rematch ───────────────────────────────────────────
  rematchBtn.addEventListener('click', () => {
    socket.emit('requestRematch');
    rematchBtn.disabled = true;
    rematchBtn.textContent = '⏳ Waiting...';
  });

  // ── Helpers ───────────────────────────────────────────

  function showScreen(name) {
    if (name === 'waiting') {
      waitingScreen.classList.remove('hidden');
      gameScreen.classList.add('hidden');
    } else {
      waitingScreen.classList.add('hidden');
      gameScreen.classList.remove('hidden');
    }
  }

  function setStatus(text, dotClass) {
    statusText.textContent = text;
    statusDot.className = 'status-dot' + (dotClass ? ' ' + dotClass : '');
  }

  function updateTurnUI(turn) {
    const isMyTurn = turn === mySymbol;
    if (isMyTurn) {
      setStatus('⚡ Your turn!', 'your-turn');
    } else {
      setStatus(`Waiting for ${opponentName}...`, 'wait-turn');
    }
    scoreX.classList.toggle('active-turn', turn === 'X');
    scoreO.classList.toggle('active-turn', turn === 'O');

    // Disable/enable cells
    cells.forEach((cell, i) => {
      cell.disabled = !isMyTurn || boardState[i] !== null || !gameActive;
    });
  }

  function renderBoard(board, winLine = [], lastMove = -1) {
    cells.forEach((cell, i) => {
      const val = board[i];
      const content = cell.querySelector('.cell-content');

      cell.className = 'cell';
      if (val === 'X') {
        cell.classList.add('x-mark', 'played');
        content.textContent = '✕';
      } else if (val === 'O') {
        cell.classList.add('o-mark', 'played');
        content.textContent = '◯';
      } else {
        content.textContent = '';
      }

      if (winLine.includes(i)) cell.classList.add('win-cell');

      // Animate last placed mark
      if (val) {
        requestAnimationFrame(() => content.classList.add('shown'));
      } else {
        content.classList.remove('shown');
      }

      cell.disabled = true; // will be re-enabled by updateTurnUI
    });
  }

  function showResult(winner, players) {
    rematchBtn.disabled = false;
    rematchBtn.textContent = '🔄 Play Again';

    if (winner === 'draw') {
      resultEmoji.textContent = '🤝';
      resultTitle.textContent = "It's a Draw!";
      resultSub.textContent   = 'Great game! Try again?';
    } else {
      const winnerPlayer = players.find(p => p.symbol === winner);
      const winName = winnerPlayer ? winnerPlayer.name : winner;
      const isMe = winner === mySymbol;
      resultEmoji.textContent = isMe ? '🏆' : '💀';
      resultTitle.textContent = isMe ? 'You Win!' : `${truncate(winName, 12)} Wins!`;
      resultSub.textContent   = isMe ? 'Legendary move! 🔥' : 'Better luck next time!';
    }

    resultModal.classList.remove('hidden');
  }

  function truncate(str, n) {
    return str.length > n ? str.slice(0, n) + '…' : str;
  }

  // ── Handle the re-join flow ───────────────────────────
  // The lobby handles createRoom/joinRoom → redirects to /game/:id
  // On the game page, we emit joinRoom again. The server handles
  // the case where room already exists and player is new (second player)
  // or redirects creator back.
}
