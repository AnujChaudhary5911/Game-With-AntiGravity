const express = require('express');
const http    = require('http');
const { Server } = require('socket.io');
const path    = require('path');

const app    = express();
const server = http.createServer(app);
const io     = new Server(server);
const PORT   = process.env.PORT || 3000;

// EJS setup
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, 'public')));

// ─── Game State ───────────────────────────────────────────────────────────────
const rooms = {};

function newRoom() {
  return {
    players: [],          // [{id, name, symbol}]
    board: Array(9).fill(null),
    currentTurn: 'X',
    gameOver: false,
    scores: { X: 0, O: 0, draws: 0 },
  };
}

function generateId() {
  return Math.random().toString(36).substring(2, 7).toUpperCase();
}

function checkWinner(board) {
  const lines = [
    [0,1,2],[3,4,5],[6,7,8],
    [0,3,6],[1,4,7],[2,5,8],
    [0,4,8],[2,4,6],
  ];
  for (const [a,b,c] of lines) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return { winner: board[a], line: [a,b,c] };
    }
  }
  if (board.every(c => c !== null)) return { winner: 'draw', line: [] };
  return null;
}

// ─── Routes ───────────────────────────────────────────────────────────────────
// Single route — everything is one page, no redirect needed
app.get('/', (req, res) => res.render('index'));

// ─── Socket.io ────────────────────────────────────────────────────────────────
io.on('connection', (socket) => {
  console.log(`[+] ${socket.id}`);

  // ── Create Room ─────────────────────────────────────────
  socket.on('createRoom', ({ playerName }) => {
    const roomId = generateId();
    rooms[roomId] = newRoom();

    const player = { id: socket.id, name: playerName || 'Player 1', symbol: 'X' };
    rooms[roomId].players.push(player);

    socket.join(roomId);
    socket.roomId = roomId;

    socket.emit('roomCreated', {
      roomId,
      symbol: 'X',
      playerName: player.name,
    });
    console.log(`Room ${roomId} created by ${player.name}`);
  });

  // ── Join Room ───────────────────────────────────────────
  socket.on('joinRoom', ({ roomId, playerName }) => {
    const id   = (roomId || '').toUpperCase().trim();
    const room = rooms[id];

    if (!room) {
      socket.emit('joinError', '❌ Room not found! Check the code and try again.');
      return;
    }

    // Already in the room? (shouldn't happen in single-page, but safe guard)
    const already = room.players.find(p => p.id === socket.id);
    if (already) {
      socket.join(id);
      socket.roomId = id;
      socket.emit('joinedRoom', {
        roomId: id,
        symbol: already.symbol,
        playerName: already.name,
        opponentName: room.players.find(p => p.id !== socket.id)?.name || '',
      });
      if (room.players.length === 2) {
        io.to(id).emit('gameStart', {
          board: room.board,
          currentTurn: room.currentTurn,
          players: room.players.map(p => ({ name: p.name, symbol: p.symbol })),
        });
      }
      return;
    }

    if (room.players.length >= 2) {
      socket.emit('joinError', '🚫 Room is full! Ask your friend to share a new code.');
      return;
    }

    const player = { id: socket.id, name: playerName || 'Player 2', symbol: 'O' };
    room.players.push(player);

    socket.join(id);
    socket.roomId = id;

    socket.emit('joinedRoom', {
      roomId: id,
      symbol: 'O',
      playerName: player.name,
      opponentName: room.players[0].name,
    });

    // Notify creator
    socket.to(id).emit('opponentJoined', { opponentName: player.name });

    // Start game for both
    io.to(id).emit('gameStart', {
      board: room.board,
      currentTurn: room.currentTurn,
      players: room.players.map(p => ({ name: p.name, symbol: p.symbol })),
    });

    console.log(`Room ${id}: ${room.players[0].name} (X) vs ${player.name} (O)`);
  });

  // ── Make Move ────────────────────────────────────────────
  socket.on('makeMove', ({ index }) => {
    const roomId = socket.roomId;
    const room   = rooms[roomId];
    if (!room || room.gameOver) return;

    const player = room.players.find(p => p.id === socket.id);
    if (!player || player.symbol !== room.currentTurn) return;
    if (room.board[index] !== null) return;

    room.board[index] = player.symbol;

    const result = checkWinner(room.board);
    if (result) {
      room.gameOver = true;
      if (result.winner === 'draw') room.scores.draws++;
      else room.scores[result.winner]++;

      io.to(roomId).emit('gameOver', {
        board:   room.board,
        winner:  result.winner,
        winLine: result.line,
        scores:  room.scores,
        players: room.players.map(p => ({ name: p.name, symbol: p.symbol })),
      });
    } else {
      room.currentTurn = room.currentTurn === 'X' ? 'O' : 'X';
      io.to(roomId).emit('boardUpdate', {
        board:       room.board,
        currentTurn: room.currentTurn,
      });
    }
  });

  // ── Rematch ──────────────────────────────────────────────
  socket.on('requestRematch', () => {
    const roomId = socket.roomId;
    const room   = rooms[roomId];
    if (!room) return;

    room.board       = Array(9).fill(null);
    room.currentTurn = 'X';
    room.gameOver    = false;

    io.to(roomId).emit('rematch', {
      board:       room.board,
      currentTurn: room.currentTurn,
    });
  });

  // ── Disconnect ───────────────────────────────────────────
  socket.on('disconnect', () => {
    const roomId = socket.roomId;
    if (roomId && rooms[roomId]) {
      // Remove this player from the room so slot opens up
      rooms[roomId].players = rooms[roomId].players.filter(p => p.id !== socket.id);

      // Notify the other player
      socket.to(roomId).emit('opponentLeft');

      // Delete room if empty
      if (rooms[roomId].players.length === 0) {
        setTimeout(() => {
          if (rooms[roomId] && rooms[roomId].players.length === 0) {
            delete rooms[roomId];
            console.log(`Room ${roomId} deleted`);
          }
        }, 30000);
      }
    }
    console.log(`[-] ${socket.id}`);
  });
});

server.listen(PORT, () => {
  console.log(`🎮 XO Battle running on http://localhost:${PORT}`);
});
