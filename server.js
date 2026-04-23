const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

// EJS setup
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, 'public')));

// ─── Game State ───────────────────────────────────────────────────────────────
const rooms = {}; // roomId -> { players: [], board: [], currentTurn: 'X', scores: {} }

function createRoom(roomId) {
  rooms[roomId] = {
    players: [],       // [{id, name, symbol}]
    board: Array(9).fill(null),
    currentTurn: 'X',
    gameOver: false,
    scores: { X: 0, O: 0, draws: 0 },
    winner: null,
  };
}

function checkWinner(board) {
  const wins = [
    [0,1,2],[3,4,5],[6,7,8], // rows
    [0,3,6],[1,4,7],[2,5,8], // cols
    [0,4,8],[2,4,6],         // diagonals
  ];
  for (const [a,b,c] of wins) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return { winner: board[a], line: [a,b,c] };
    }
  }
  if (board.every(cell => cell !== null)) return { winner: 'draw', line: [] };
  return null;
}

function generateRoomId() {
  return Math.random().toString(36).substring(2, 7).toUpperCase();
}

// ─── Routes ───────────────────────────────────────────────────────────────────
app.get('/', (req, res) => {
  res.render('index');
});

app.get('/game/:roomId', (req, res) => {
  const roomId = req.params.roomId.toUpperCase();
  res.render('game', { roomId });
});

// ─── Socket.io ────────────────────────────────────────────────────────────────
io.on('connection', (socket) => {
  console.log(`[+] Connected: ${socket.id}`);

  // Create a new room
  socket.on('createRoom', ({ playerName }) => {
    const roomId = generateRoomId();
    createRoom(roomId);
    socket.join(roomId);
    socket.roomId = roomId;
    socket.playerName = playerName || 'Player 1';

    const player = { id: socket.id, name: socket.playerName, symbol: 'X' };
    rooms[roomId].players.push(player);

    socket.emit('roomCreated', {
      roomId,
      symbol: 'X',
      playerName: socket.playerName,
    });
    console.log(`Room ${roomId} created by ${socket.playerName}`);
  });

  // Join existing room
  socket.on('joinRoom', ({ roomId, playerName }) => {
    const id = roomId.toUpperCase();
    const room = rooms[id];

    if (!room) {
      socket.emit('joinError', 'Room not found! Check the code and try again.');
      return;
    }

    // Check if this socket is already in the room (page refresh / reconnect)
    const existingIdx = room.players.findIndex(p => p.id === socket.id);
    if (existingIdx !== -1) {
      // Already registered — just re-sync state
      socket.join(id);
      socket.roomId = id;
      const me = room.players[existingIdx];
      socket.emit('joinedRoom', {
        roomId: id,
        symbol: me.symbol,
        playerName: me.name,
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
      socket.emit('joinError', 'Room is full! Game already in progress.');
      return;
    }

    socket.join(id);
    socket.roomId = id;
    socket.playerName = playerName || 'Player 2';

    const player = { id: socket.id, name: socket.playerName, symbol: 'O' };
    room.players.push(player);

    socket.emit('joinedRoom', {
      roomId: id,
      symbol: 'O',
      playerName: socket.playerName,
      opponentName: room.players[0].name,
    });

    // Notify Player 1 that opponent joined
    socket.to(id).emit('opponentJoined', { opponentName: socket.playerName });

    // Start the game for both players
    io.to(id).emit('gameStart', {
      board: room.board,
      currentTurn: room.currentTurn,
      players: room.players.map(p => ({ name: p.name, symbol: p.symbol })),
    });
    console.log(`Room ${id}: ${room.players[0].name} vs ${socket.playerName}`);
  });

  // Player makes a move
  socket.on('makeMove', ({ index }) => {
    const roomId = socket.roomId;
    const room = rooms[roomId];
    if (!room || room.gameOver) return;

    const player = room.players.find(p => p.id === socket.id);
    if (!player) return;
    if (player.symbol !== room.currentTurn) return; // not your turn
    if (room.board[index] !== null) return; // cell taken

    room.board[index] = player.symbol;

    const result = checkWinner(room.board);
    if (result) {
      room.gameOver = true;
      room.winner = result.winner;
      if (result.winner === 'draw') {
        room.scores.draws++;
      } else {
        room.scores[result.winner]++;
      }
      io.to(roomId).emit('gameOver', {
        board: room.board,
        winner: result.winner,
        winLine: result.line,
        scores: room.scores,
        players: room.players.map(p => ({ name: p.name, symbol: p.symbol })),
      });
    } else {
      room.currentTurn = room.currentTurn === 'X' ? 'O' : 'X';
      io.to(roomId).emit('boardUpdate', {
        board: room.board,
        currentTurn: room.currentTurn,
        lastMove: index,
      });
    }
  });

  // Rematch request
  socket.on('requestRematch', () => {
    const roomId = socket.roomId;
    const room = rooms[roomId];
    if (!room) return;

    // Reset board
    room.board = Array(9).fill(null);
    room.currentTurn = 'X';
    room.gameOver = false;
    room.winner = null;

    io.to(roomId).emit('rematch', {
      board: room.board,
      currentTurn: room.currentTurn,
    });
  });

  // Disconnect
  socket.on('disconnect', () => {
    const roomId = socket.roomId;
    if (roomId && rooms[roomId]) {
      socket.to(roomId).emit('opponentLeft', { message: 'Opponent left the game!' });
      // Cleanup room after a delay
      setTimeout(() => {
        if (rooms[roomId]) {
          const stillConnected = rooms[roomId].players.filter(
            p => io.sockets.sockets.has(p.id)
          );
          if (stillConnected.length === 0) {
            delete rooms[roomId];
            console.log(`Room ${roomId} deleted (empty)`);
          }
        }
      }, 60000);
    }
    console.log(`[-] Disconnected: ${socket.id}`);
  });
});

server.listen(PORT, () => {
  console.log(`🎮 Game server running on http://localhost:${PORT}`);
});
