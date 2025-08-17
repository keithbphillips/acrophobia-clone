const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

const app = express();
const server = http.createServer(app);
const io = socketIo(server);

const PORT = process.env.PORT || 3000;

app.use(express.static('public'));

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const games = new Map();
const players = new Map();

const GAME_STATES = {
    WAITING: 'waiting',
    SUBMITTING: 'submitting', 
    VOTING: 'voting',
    RESULTS: 'results',
    FACEOFF: 'faceoff'
};

const CATEGORIES = [
    'Sports', 'Food & Drink', 'Movies & TV', 'Music', 'Technology', 'Travel',
    'Animals', 'Science', 'History', 'Literature', 'Current Events', 'Fashion',
    'Weather', 'Celebrities', 'Video Games', 'Education', 'Health', 'Politics',
    'Art', 'Comedy', 'Horror', 'Romance', 'Adventure', 'Mystery'
];

function generateAcronym() {
    const length = Math.floor(Math.random() * 5) + 3; // 3-7 letters
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    let acronym = '';
    
    for (let i = 0; i < length; i++) {
        acronym += letters.charAt(Math.floor(Math.random() * letters.length));
    }
    
    return acronym;
}

function getRandomCategory() {
    return CATEGORIES[Math.floor(Math.random() * CATEGORIES.length)];
}

function createGame(roomId, hostId) {
    return {
        id: roomId,
        host: hostId,
        players: new Map(),
        state: GAME_STATES.WAITING,
        round: 0,
        currentAcronym: '',
        currentCategory: '',
        submissions: new Map(),
        votes: new Map(),
        scores: new Map(),
        timeLimit: 90,
        timer: null,
        maxPlayers: 11,
        targetScore: 30,
        faceoffPlayers: []
    };
}

function startSubmissionPhase(game) {
    game.state = GAME_STATES.SUBMITTING;
    game.round++;
    game.currentAcronym = generateAcronym();
    game.currentCategory = getRandomCategory();
    game.submissions.clear();
    game.votes.clear();
    
    game.timeLimit = game.currentAcronym.length <= 5 ? 90 : 120;
    
    io.to(game.id).emit('submissionPhase', {
        acronym: game.currentAcronym,
        category: game.currentCategory,
        timeLimit: game.timeLimit,
        round: game.round
    });
    
    game.timer = setTimeout(() => {
        startVotingPhase(game);
    }, game.timeLimit * 1000);
}

function startVotingPhase(game) {
    if (game.timer) {
        clearTimeout(game.timer);
        game.timer = null;
    }
    
    if (game.submissions.size < 2) {
        startSubmissionPhase(game);
        return;
    }
    
    game.state = GAME_STATES.VOTING;
    
    const anonymousSubmissions = Array.from(game.submissions.entries()).map(([playerId, submission], index) => ({
        id: index,
        text: submission,
        playerId: playerId
    }));
    
    io.to(game.id).emit('votingPhase', {
        submissions: anonymousSubmissions.map(s => ({ id: s.id, text: s.text }))
    });
    
    game.timer = setTimeout(() => {
        calculateResults(game, anonymousSubmissions);
    }, 30000);
}

function calculateResults(game, submissions) {
    if (game.timer) {
        clearTimeout(game.timer);
        game.timer = null;
    }
    
    const voteCounts = new Map();
    submissions.forEach(sub => voteCounts.set(sub.id, 0));
    
    game.votes.forEach(voteId => {
        if (voteCounts.has(voteId)) {
            voteCounts.set(voteId, voteCounts.get(voteId) + 1);
        }
    });
    
    let maxVotes = 0;
    let winners = [];
    
    voteCounts.forEach((votes, submissionId) => {
        if (votes > maxVotes) {
            maxVotes = votes;
            winners = [submissionId];
        } else if (votes === maxVotes) {
            winners.push(submissionId);
        }
    });
    
    const results = submissions.map(sub => ({
        player: game.players.get(sub.playerId)?.name || 'Unknown',
        text: sub.text,
        votes: voteCounts.get(sub.id),
        winner: winners.includes(sub.id)
    }));
    
    winners.forEach(winnerId => {
        const winner = submissions.find(s => s.id === winnerId);
        if (winner) {
            const currentScore = game.scores.get(winner.playerId) || 0;
            game.scores.set(winner.playerId, currentScore + maxVotes);
        }
    });
    
    game.state = GAME_STATES.RESULTS;
    
    io.to(game.id).emit('results', {
        results,
        scores: Object.fromEntries(
            Array.from(game.scores.entries()).map(([id, score]) => [
                game.players.get(id)?.name || 'Unknown',
                score
            ])
        )
    });
    
    const topPlayers = Array.from(game.scores.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2);
    
    if (topPlayers.length >= 2 && topPlayers[0][1] >= game.targetScore) {
        setTimeout(() => startFaceoff(game, topPlayers), 5000);
    } else {
        setTimeout(() => startSubmissionPhase(game), 5000);
    }
}

function startFaceoff(game, topPlayers) {
    game.state = GAME_STATES.FACEOFF;
    game.faceoffPlayers = topPlayers.map(([id]) => id);
    game.submissions.clear();
    game.votes.clear();
    
    game.currentAcronym = generateAcronym();
    game.currentCategory = getRandomCategory();
    
    io.to(game.id).emit('faceoffPhase', {
        acronym: game.currentAcronym,
        category: game.currentCategory,
        players: game.faceoffPlayers.map(id => game.players.get(id)?.name || 'Unknown')
    });
    
    game.timer = setTimeout(() => {
        endFaceoff(game);
    }, 120000);
}

function endFaceoff(game) {
    if (game.timer) {
        clearTimeout(game.timer);
        game.timer = null;
    }
    
    const submissions = Array.from(game.submissions.entries()).map(([playerId, submission], index) => ({
        id: index,
        text: submission,
        playerId: playerId
    }));
    
    const voteCounts = new Map();
    submissions.forEach(sub => voteCounts.set(sub.id, 0));
    
    game.votes.forEach(voteId => {
        if (voteCounts.has(voteId)) {
            voteCounts.set(voteId, voteCounts.get(voteId) + 1);
        }
    });
    
    let winner = null;
    let maxVotes = -1;
    
    submissions.forEach(sub => {
        const votes = voteCounts.get(sub.id) || 0;
        if (votes > maxVotes) {
            maxVotes = votes;
            winner = sub.playerId;
        }
    });
    
    io.to(game.id).emit('gameWinner', {
        winner: game.players.get(winner)?.name || 'Unknown',
        finalScores: Object.fromEntries(
            Array.from(game.scores.entries()).map(([id, score]) => [
                game.players.get(id)?.name || 'Unknown',
                score
            ])
        )
    });
    
    setTimeout(() => {
        game.state = GAME_STATES.WAITING;
        game.round = 0;
        game.scores.clear();
        game.submissions.clear();
        game.votes.clear();
        io.to(game.id).emit('gameReset');
    }, 10000);
}

io.on('connection', (socket) => {
    console.log('User connected:', socket.id);
    
    socket.on('joinGame', (data) => {
        const { playerName, roomId } = data;
        
        if (!playerName || playerName.trim().length === 0) {
            socket.emit('error', 'Invalid player name');
            return;
        }
        
        let game = games.get(roomId);
        
        if (!game) {
            game = createGame(roomId, socket.id);
            games.set(roomId, game);
        }
        
        if (game.players.size >= game.maxPlayers) {
            socket.emit('error', 'Game is full');
            return;
        }
        
        const nameExists = Array.from(game.players.values()).some(p => p.name === playerName.trim());
        if (nameExists) {
            socket.emit('error', 'Name already taken');
            return;
        }
        
        const player = {
            id: socket.id,
            name: playerName.trim(),
            roomId: roomId
        };
        
        game.players.set(socket.id, player);
        players.set(socket.id, player);
        socket.join(roomId);
        
        socket.emit('joinedGame', {
            roomId: roomId,
            playerName: playerName.trim(),
            isHost: socket.id === game.host
        });
        
        io.to(roomId).emit('playerUpdate', {
            players: Array.from(game.players.values()).map(p => p.name),
            playerCount: game.players.size
        });
    });
    
    socket.on('startGame', () => {
        const player = players.get(socket.id);
        if (!player) return;
        
        const game = games.get(player.roomId);
        if (!game || game.host !== socket.id || game.state !== GAME_STATES.WAITING) return;
        
        if (game.players.size < 2) {
            socket.emit('error', 'Need at least 2 players to start');
            return;
        }
        
        startSubmissionPhase(game);
    });
    
    socket.on('submitAcro', (submission) => {
        const player = players.get(socket.id);
        if (!player) return;
        
        const game = games.get(player.roomId);
        if (!game || (game.state !== GAME_STATES.SUBMITTING && game.state !== GAME_STATES.FACEOFF)) return;
        
        if (game.state === GAME_STATES.FACEOFF && !game.faceoffPlayers.includes(socket.id)) {
            return;
        }
        
        if (!submission || submission.trim().length === 0) return;
        
        game.submissions.set(socket.id, submission.trim());
        
        socket.emit('submissionReceived');
        
        if (game.state === GAME_STATES.SUBMITTING && game.submissions.size === game.players.size) {
            startVotingPhase(game);
        } else if (game.state === GAME_STATES.FACEOFF && game.submissions.size === game.faceoffPlayers.length) {
            endFaceoff(game);
        }
    });
    
    socket.on('vote', (submissionId) => {
        const player = players.get(socket.id);
        if (!player) return;
        
        const game = games.get(player.roomId);
        if (!game || (game.state !== GAME_STATES.VOTING && game.state !== GAME_STATES.FACEOFF)) return;
        
        if (game.state === GAME_STATES.FACEOFF && game.faceoffPlayers.includes(socket.id)) {
            return;
        }
        
        const playerSubmittedThisId = Array.from(game.submissions.entries())
            .find(([playerId]) => playerId === socket.id);
        
        if (playerSubmittedThisId) {
            const submissions = Array.from(game.submissions.entries());
            const submissionIndex = submissions.findIndex(([playerId]) => playerId === socket.id);
            if (submissionIndex === submissionId) {
                return;
            }
        }
        
        game.votes.set(socket.id, submissionId);
        socket.emit('voteReceived');
    });
    
    socket.on('disconnect', () => {
        console.log('User disconnected:', socket.id);
        
        const player = players.get(socket.id);
        if (player) {
            const game = games.get(player.roomId);
            if (game) {
                game.players.delete(socket.id);
                
                if (game.players.size === 0) {
                    if (game.timer) clearTimeout(game.timer);
                    games.delete(player.roomId);
                } else {
                    if (game.host === socket.id) {
                        game.host = game.players.keys().next().value;
                    }
                    
                    io.to(player.roomId).emit('playerUpdate', {
                        players: Array.from(game.players.values()).map(p => p.name),
                        playerCount: game.players.size
                    });
                }
            }
            players.delete(socket.id);
        }
    });
});

server.listen(PORT, () => {
    console.log(`Acrophobia server running on port ${PORT}`);
});