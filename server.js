const express = require('express');
const http = require('http');
const { WebSocketServer } = require('ws');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

app.use(express.static(path.join(__dirname, 'public')));

const games = {};

function generateGameId() {
    let id;
    do {
        id = Math.random().toString(36).substring(2, 6).toUpperCase();
    } while (games[id]);
    return id;
}

function checkWin(board) {
    const winPatterns = [
        [0, 1, 2], [3, 4, 5], [6, 7, 8], // Lignes
        [0, 3, 6], [1, 4, 7], [2, 5, 8], // Colonnes
        [0, 4, 8], [2, 4, 6]              // Diagonales
    ];
    for (let pattern of winPatterns) {
        const [a, b, c] = pattern;
        if (board[a] && board[a] === board[b] && board[a] === board[c]) {
            return { winner: board[a], line: pattern };
        }
    }
    if (board.every(cell => cell !== null)) return { winner: 'draw' };
    return null;
}

wss.on('connection', (ws) => {
    let myGameId = null;
    let mySymbol = null;

    ws.on('message', (message) => {
        const msg = JSON.parse(message);

        switch (msg.type) {
            case 'create':
                myGameId = generateGameId();
                mySymbol = 'X';
                games[myGameId] = {
                    players: { X: ws, O: null },
                    names: { X: msg.name || 'Joueur X', O: 'Joueur O' },
                    board: Array(9).fill(null),
                    scores: { X: 0, O: 0, draw: 0 },
                    currentTurn: 'X'
                };
                ws.send(JSON.stringify({ type: 'created', gameId: myGameId, symbol: mySymbol }));
                break;

            case 'join': {
                const code = msg.gameId.toUpperCase();
                if (!games[code]) {
                    ws.send(JSON.stringify({ type: 'error', message: 'Partie introuvable.' }));
                    return;
                }
                if (games[code].players.O !== null) {
                    ws.send(JSON.stringify({ type: 'error', message: 'Salon complet.' }));
                    return;
                }

                myGameId = code;
                mySymbol = 'O';
                games[code].players.O = ws;
                games[code].names.O = msg.name || 'Joueur O';
                const game = games[code];

                ws.send(JSON.stringify({
                    type: 'joined', gameId: code, symbol: 'O',
                    board: game.board, scores: game.scores, names: game.names, current: game.currentTurn
                }));

                if (game.players.X) {
                    game.players.X.send(JSON.stringify({
                        type: 'opponentJoined',
                        board: game.board, scores: game.scores, names: game.names, current: game.currentTurn
                    }));
                }
                break;
            }

            case 'move': {
                const game = games[myGameId];
                if (!game || game.currentTurn !== mySymbol || game.board[msg.index] !== null) return;

                game.board[msg.index] = mySymbol;
                const result = checkWin(game.board);

                if (result) {
                    if (result.winner === 'draw') {
                        game.scores.draw++;
                        broadcast(game, { type: 'gameOver', winner: 'draw', board: game.board, scores: game.scores });
                    } else {
                        game.scores[result.winner]++;
                        broadcast(game, { type: 'gameOver', winner: result.winner, line: result.line, board: game.board, scores: game.scores });
                    }
                } else {
                    game.currentTurn = game.currentTurn === 'X' ? 'O' : 'X';
                    broadcast(game, { type: 'update', board: game.board, current: game.currentTurn });
                }
                break;
            }

            case 'restart': {
                const game = games[myGameId];
                if (!game) return;
                game.board = Array(9).fill(null);
                game.currentTurn = 'X';
                broadcast(game, { type: 'restart', board: game.board, scores: game.scores, current: game.currentTurn });
                break;
            }

            case 'message': {
                const game = games[myGameId];
                if (!game) return;
                broadcast(game, { type: 'message', from: mySymbol, text: msg.text });
                break;
            }
        }
    });

    ws.on('close', () => {
        const game = games[myGameId];
        if (game) {
            if (mySymbol === 'X') game.players.X = null;
            if (mySymbol === 'O') game.players.O = null;

            if (!game.players.X && !game.players.O) {
                delete games[myGameId];
            } else {
                const opponent = mySymbol === 'X' ? game.players.O : game.players.X;
                if (opponent) opponent.send(JSON.stringify({ type: 'opponentLeft' }));
            }
        }
    });
});

function broadcast(game, data) {
    const payload = JSON.stringify(data);
    if (game.players.X) game.players.X.send(payload);
    if (game.players.O) game.players.O.send(payload);
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Serveur démarré sur le port ${PORT}`));