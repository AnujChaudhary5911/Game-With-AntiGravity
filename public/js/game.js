/* ── game.js — Single-page multiplayer logic ────────────
   No page redirects — socket stays alive the whole time!
   ──────────────────────────────────────────────────────── */

(function () {
  const socket = io();

  // ── UI Elements ─────────────────────────────────────────
  const screens       = document.querySelectorAll('.screen');
  const lobbyScreen   = document.getElementById('lobbyScreen');
  const waitingScreen = document.getElementById('waitingScreen');
  const gameScreen    = document.getElementById('gameScreen');
  const lobbyError    = document.getElementById('lobbyError');
  const createBtn     = document.getElementById('createBtn');
  const joinBtn       = document.getElementById('joinBtn');
  const playerInput   = document.getElementById('playerNameInput');
  const roomCodeInput = document.getElementById('roomCodeInput');
  const waitRoomCode  = document.getElementById('waitRoomCode');
  const copyBtn       = document.getElementById('copyBtn');
  const copyHint      = document.getElementById('copyHint');
  const backBtn       = document.getElementById('backToLobbyBtn');
  const leaveBtn      = document.getElementById('leaveBtn');
  const leaveFromResult = document.getElementById('leaveFromResult');
  const headerRoomId  = document.getElementById('headerRoomId');
  const statusDot     = document.getElementById('statusDot');
  const statusText    = document.getElementById('statusText');
  const nameX         = document.getElementById('nameX');
  const nameO         = document.getElementById('nameO');
  const numX          = document.getElementById('numX');
  const numO          = document.getElementById('numO');
  const numDraw       = document.getElementById('numDraw');
  const scoreX        = document.getElementById('scoreX');
  const scoreO        = document.getElementById('scoreO');
  const cells         = Array.from(document.querySelectorAll('.cell'));
  const resultModal   = document.getElementById('resultModal');
  const resultEmoji   = document.getElementById('resultEmoji');
  const resultTitle   = document.getElementById('resultTitle');
  const resultSub     = document.getElementById('resultSub');
  const rematchBtn    = document.getElementById('rematchBtn');

  // ── State ────────────────────────────────────────────────
  let mySymbol     = null;
  let myName       = '';
  let opponentName = 'Opponent';
  let currentTurn  = 'X';
  let gameActive   = false;
  let boardState   = Array(9).fill(null);
  let currentRoom  = null;

  // ── Screen Switch ────────────────────────────────────────
  function showScreen(name) {
    screens.forEach(s => s.classList.remove('active'));
    document.getElementById(name + 'Screen').classList.add('active');
  }

  // ── Helpers ──────────────────────────────────────────────
  function getPlayerName() {
    return playerInput.value.trim() || 'Player';
  }
  function showError(msg) {
    lobbyError.textContent = msg;
    lobbyError.style.display = 'block';
    setTimeout(() => { lobbyError.style.display = 'none'; }, 4000);
  }
  function setStatus(text, dotClass) {
    statusText.textContent = text;
    statusDot.className = 'status-dot' + (dotClass ? ' ' + dotClass : '');
  }
  function trunc(str, n) {
    return str && str.length > n ? str.slice(0, n) + '…' : str;
  }

  // ── Lobby Buttons ────────────────────────────────────────
  createBtn.addEventListener('click', () => {
    myName = getPlayerName();
    socket.emit('createRoom', { playerName: myName });
  });

  joinBtn.addEventListener('click', () => {
    const code = roomCodeInput.value.trim().toUpperCase();
    if (!code) { showError('Please enter a room code!'); return; }
    myName = getPlayerName();
    socket.emit('joinRoom', { roomId: code, playerName: myName });
  });

  roomCodeInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') joinBtn.click();
  });
  roomCodeInput.addEventListener('input', e => {
    e.target.value = e.target.value.toUpperCase();
  });

  // ── Copy Room Code ───────────────────────────────────────
  copyBtn.addEventListener('click', () => {
    if (!currentRoom) return;
    navigator.clipboard.writeText(currentRoom).then(() => {
      copyHint.textContent = '✅ Copied!';
      setTimeout(() => { copyHint.textContent = ''; }, 2500);
    });
  });

  // ── Back / Leave ─────────────────────────────────────────
  function goToLobby() {
    currentRoom  = null;
    mySymbol     = null;
    gameActive   = false;
    boardState   = Array(9).fill(null);
    resetBoard();
    resultModal.classList.add('hidden');
    showScreen('lobby');
    roomCodeInput.value = '';
  }

  backBtn.addEventListener('click', goToLobby);
  leaveBtn.addEventListener('click', goToLobby);
  leaveFromResult.addEventListener('click', goToLobby);

  // ── Socket Events ─────────────────────────────────────────

  // P1: Room created — show waiting screen
  socket.on('roomCreated', ({ roomId, symbol, playerName }) => {
    mySymbol    = symbol;
    myName      = playerName;
    currentRoom = roomId;
    waitRoomCode.textContent = roomId;
    headerRoomId.textContent = roomId;
    showScreen('waiting');
  });

  // P2: Joined a room
  socket.on('joinedRoom', ({ roomId, symbol, playerName, opponentName: opp }) => {
    mySymbol     = symbol;
    myName       = playerName;
    opponentName = opp;
    currentRoom  = roomId;
    headerRoomId.textContent = roomId;
    setStatus('Connected! Game starting...', 'connected');
  });

  // Error joining
  socket.on('joinError', (msg) => {
    showError(msg);
  });

  // P1 notified that opponent joined
  socket.on('opponentJoined', ({ opponentName: opp }) => {
    opponentName = opp;
    setStatus(`${trunc(opp, 12)} joined! 🎮`, 'connected');
  });

  // Both players: game started
  socket.on('gameStart', ({ board, currentTurn: turn, players }) => {
    boardState  = board;
    currentTurn = turn;
    gameActive  = true;

    const xPlayer = players.find(p => p.symbol === 'X');
    const oPlayer = players.find(p => p.symbol === 'O');
    if (xPlayer) nameX.textContent = trunc(xPlayer.name, 9);
    if (oPlayer) nameO.textContent = trunc(oPlayer.name, 9);

    resetBoard();
    renderBoard(board, []);
    showScreen('game');
    updateTurnUI(turn);
    resultModal.classList.add('hidden');
  });

  // Board updated after a move
  socket.on('boardUpdate', ({ board, currentTurn: turn }) => {
    boardState  = board;
    currentTurn = turn;
    renderBoard(board, []);
    updateTurnUI(turn);
    resultModal.classList.add('hidden');
  });

  // Game over
  socket.on('gameOver', ({ board, winner, winLine, scores, players }) => {
    boardState = board;
    gameActive = false;
    renderBoard(board, winLine);
    numX.textContent    = scores.X;
    numO.textContent    = scores.O;
    numDraw.textContent = scores.draws;
    scoreX.classList.remove('active-turn');
    scoreO.classList.remove('active-turn');
    setTimeout(() => showResult(winner, players), 700);
  });

  // Rematch
  socket.on('rematch', ({ board, currentTurn: turn }) => {
    boardState  = board;
    currentTurn = turn;
    gameActive  = true;
    resetBoard();
    renderBoard(board, []);
    updateTurnUI(turn);
    resultModal.classList.add('hidden');
    rematchBtn.disabled = false;
    rematchBtn.textContent = '🔄 Play Again';
  });

  // Opponent left
  socket.on('opponentLeft', () => {
    gameActive = false;
    setStatus('⚠️ Opponent left the game!', '');
    resultEmoji.textContent = '😢';
    resultTitle.textContent = 'Opponent Left';
    resultSub.textContent   = 'Your friend disconnected.';
    rematchBtn.style.display = 'none';
    resultModal.classList.remove('hidden');
  });

  // ── Cell Click ────────────────────────────────────────────
  cells.forEach(cell => {
    cell.addEventListener('click', () => {
      if (!gameActive || currentTurn !== mySymbol) return;
      const idx = parseInt(cell.dataset.index);
      if (boardState[idx] !== null) return;
      socket.emit('makeMove', { index: idx });
    });
  });

  // ── Rematch ───────────────────────────────────────────────
  rematchBtn.addEventListener('click', () => {
    socket.emit('requestRematch');
    rematchBtn.disabled = true;
    rematchBtn.textContent = '⏳ Waiting...';
    rematchBtn.style.display = 'flex';
  });

  // ── Board Rendering ───────────────────────────────────────
  function resetBoard() {
    cells.forEach(cell => {
      cell.className = 'cell';
      cell.disabled  = true;
      const content  = cell.querySelector('.cell-content');
      content.textContent = '';
      content.classList.remove('shown');
    });
  }

  function renderBoard(board, winLine = []) {
    cells.forEach((cell, i) => {
      const val     = board[i];
      const content = cell.querySelector('.cell-content');
      cell.classList.remove('x-mark', 'o-mark', 'played', 'win-cell');

      if (val === 'X') {
        cell.classList.add('x-mark', 'played');
        content.textContent = '✕';
        requestAnimationFrame(() => content.classList.add('shown'));
      } else if (val === 'O') {
        cell.classList.add('o-mark', 'played');
        content.textContent = '◯';
        requestAnimationFrame(() => content.classList.add('shown'));
      } else {
        content.textContent = '';
        content.classList.remove('shown');
      }

      if (winLine.includes(i)) cell.classList.add('win-cell');
      cell.disabled = true; // re-enabled by updateTurnUI
    });
  }

  function updateTurnUI(turn) {
    const isMyTurn = turn === mySymbol;
    if (isMyTurn) {
      setStatus('⚡ Your turn!', 'your-turn');
    } else {
      setStatus(`Waiting for ${trunc(opponentName, 12)}...`, 'wait-turn');
    }
    scoreX.classList.toggle('active-turn', turn === 'X');
    scoreO.classList.toggle('active-turn', turn === 'O');

    cells.forEach((cell, i) => {
      cell.disabled = !isMyTurn || boardState[i] !== null || !gameActive;
    });
  }

  function showResult(winner, players) {
    rematchBtn.style.display = 'flex';
    rematchBtn.disabled      = false;
    rematchBtn.textContent   = '🔄 Play Again';

    if (winner === 'draw') {
      resultEmoji.textContent = '🤝';
      resultTitle.textContent = "It's a Draw!";
      resultSub.textContent   = 'Close game! Try again?';
    } else {
      const wp    = players.find(p => p.symbol === winner);
      const wName = wp ? wp.name : winner;
      const isMe  = winner === mySymbol;
      resultEmoji.textContent = isMe ? '🏆' : '💀';
      resultTitle.textContent = isMe ? 'You Win! 🔥' : `${trunc(wName, 14)} Wins!`;
      resultSub.textContent   = isMe ? 'Legendary! 🎯' : 'Better luck next time!';
    }
    resultModal.classList.remove('hidden');
  }

})();
