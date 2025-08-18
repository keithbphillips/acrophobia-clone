const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const session = require('express-session');
const rateLimit = require('express-rate-limit');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

// Import our modules
const { sequelize, User, GameSession, GameParticipant, UserSession } = require('./models');
const { AuthService, authenticateSocket, authenticateHttp } = require('./auth');
const { GameManager } = require('./gameManager');

const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    },
    transports: ['websocket', 'polling'],
    pingTimeout: 60000,
    pingInterval: 25000
});

const PORT = process.env.PORT || 3000;

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Session middleware
app.use(session({
    secret: process.env.SESSION_SECRET || 'acrophobia-secret-key-change-in-production',
    resave: false,
    saveUninitialized: false,
    cookie: { 
        secure: process.env.NODE_ENV === 'production',
        maxAge: 24 * 60 * 60 * 1000 // 24 hours
    }
}));

// Rate limiting
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 20, // limit each IP to 20 requests per windowMs (increased for testing)
    message: { success: false, error: 'Too many authentication attempts, please try again later' }
});

const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 200,
    message: { success: false, error: 'Too many requests, please try again later' }
});

app.use('/acromatch/auth', authLimiter);
app.use('/acromatch/api', apiLimiter);

// Serve static files
app.use('/acromatch', express.static('public'));

// Initialize game manager
const gameManager = new GameManager(io);

// Authentication routes
app.post('/acromatch/auth/register', async (req, res) => {
    try {
        console.log('Registration attempt:', req.body);
        const user = await AuthService.register(req.body);
        console.log('User registered successfully:', user.username);
        res.status(201).json({ 
            success: true, 
            message: 'User created successfully',
            user 
        });
    } catch (error) {
        console.error('Registration error:', error.message);
        res.status(400).json({ 
            success: false, 
            error: error.message 
        });
    }
});

app.post('/acromatch/auth/login', async (req, res) => {
    try {
        console.log('Login attempt:', req.body);
        const ipAddress = req.ip || req.connection.remoteAddress;
        const userAgent = req.get('User-Agent');
        
        const result = await AuthService.login(req.body, ipAddress, userAgent);
        
        req.session.sessionToken = result.sessionToken;
        req.session.userId = result.user.id;
        
        console.log('Login successful for user:', result.user.username);
        res.json({ 
            success: true, 
            ...result 
        });
    } catch (error) {
        console.error('Login error:', error.message);
        res.status(401).json({ 
            success: false, 
            error: error.message 
        });
    }
});

app.post('/acromatch/auth/logout', authenticateHttp, async (req, res) => {
    try {
        const sessionToken = req.headers.authorization || req.session.sessionToken;
        await AuthService.logout(sessionToken);
        req.session.destroy();
        res.json({ success: true, message: 'Logged out successfully' });
    } catch (error) {
        res.status(500).json({ 
            success: false, 
            error: error.message 
        });
    }
});

// Game routes
app.get('/acromatch/api/games', authenticateHttp, async (req, res) => {
    try {
        const activeGames = await GameSession.findAll({
            where: { isActive: true },
            include: [
                { 
                    model: GameParticipant, 
                    where: { isConnected: true },
                    required: false,
                    include: [{ model: User, attributes: ['username'] }]
                }
            ],
            attributes: ['roomId', 'state', 'maxPlayers', 'createdAt']
        });

        const gameList = activeGames.map(game => ({
            roomId: game.roomId,
            state: game.state,
            playerCount: game.GameParticipants.length,
            maxPlayers: game.maxPlayers,
            players: game.GameParticipants.map(p => p.User.username),
            createdAt: game.createdAt
        }));

        res.json({ success: true, games: gameList });
    } catch (error) {
        res.status(500).json({ 
            success: false, 
            error: error.message 
        });
    }
});

app.get('/acromatch/api/user/profile', authenticateHttp, async (req, res) => {
    try {
        const user = await User.findByPk(req.user.id, {
            attributes: ['id', 'username', 'email', 'gamesPlayed', 'gamesWon', 'totalScore', 'createdAt']
        });
        res.json({ success: true, user });
    } catch (error) {
        res.status(500).json({ 
            success: false, 
            error: error.message 
        });
    }
});

// Test route
app.get('/acromatch/test', (req, res) => {
    res.json({ status: 'Server is running', timestamp: new Date() });
});

// Main routes
app.get('/acromatch/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/acromatch', (req, res) => {
    res.redirect('/acromatch/');
});

// Socket.IO authentication middleware
io.use(authenticateSocket);

// Socket.IO connection handling
io.on('connection', async (socket) => {
    console.log(`User connected: ${socket.user.username} (${socket.id})`);

    // Update user online status
    await socket.user.update({ 
        isOnline: true, 
        lastSeen: new Date() 
    });

    // Heartbeat system
    let heartbeatInterval;
    const startHeartbeat = () => {
        heartbeatInterval = setInterval(() => {
            socket.emit('ping');
        }, 30000);
    };

    socket.on('pong', async () => {
        await socket.user.update({ lastSeen: new Date() });
    });

    startHeartbeat();

    // Game event handlers
    socket.on('createGame', async (data) => {
        try {
            console.log(`User ${socket.user.username} attempting to create game with data:`, data);
            const { roomId } = data;
            const gameSession = await gameManager.createGame(socket.user.id, roomId);
            
            socket.join(roomId);
            socket.emit('gameCreated', { 
                roomId: gameSession.roomId,
                isHost: true 
            });
            
            // Emit updated player list
            const participants = await GameParticipant.findAll({
                where: { gameSessionId: gameSession.id, isConnected: true },
                include: [{ model: User, attributes: ['username'] }]
            });

            io.to(roomId).emit('playerUpdate', {
                players: participants.map(p => p.User.username),
                playerCount: participants.length
            });

            console.log(`Game created successfully: ${roomId}`);

        } catch (error) {
            console.error('Error creating game:', error);
            socket.emit('error', error.message);
        }
    });

    socket.on('joinGame', async (data) => {
        try {
            const { roomId } = data;
            
            const gameSession = await GameSession.findOne({
                where: { roomId, isActive: true }
            });

            if (!gameSession) {
                socket.emit('error', 'Game not found');
                return;
            }

            await gameManager.joinGame(gameSession.id, socket.user.id, socket.id);
            
            socket.join(roomId);
            socket.emit('joinedGame', {
                roomId,
                playerName: socket.user.username,
                isHost: gameSession.hostId === socket.user.id
            });

            // Emit updated player list
            const participants = await GameParticipant.findAll({
                where: { gameSessionId: gameSession.id, isConnected: true },
                include: [{ model: User, attributes: ['username'] }]
            });

            io.to(roomId).emit('playerUpdate', {
                players: participants.map(p => p.User.username),
                playerCount: participants.length
            });

        } catch (error) {
            socket.emit('error', error.message);
        }
    });

    socket.on('startGame', async (data) => {
        try {
            const { roomId } = data;
            await gameManager.startGame(roomId, socket.user.id);
        } catch (error) {
            socket.emit('error', error.message);
        }
    });

    socket.on('submitAcro', async (data) => {
        try {
            const { roomId, submission } = data;
            await gameManager.submitAcro(roomId, socket.user.id, submission);
            socket.emit('submissionReceived');
        } catch (error) {
            socket.emit('error', error.message);
        }
    });

    socket.on('vote', async (data) => {
        try {
            const { roomId, submissionId } = data;
            await gameManager.vote(roomId, socket.user.id, submissionId);
            socket.emit('voteReceived');
        } catch (error) {
            socket.emit('error', error.message);
        }
    });

    socket.on('reconnectToGame', async (data) => {
        try {
            const { roomId } = data;
            
            // Find user's active participation
            const participant = await GameParticipant.findOne({
                where: { userId: socket.user.id, isConnected: false },
                include: [{ 
                    model: GameSession, 
                    where: { roomId, isActive: true } 
                }]
            });

            if (participant) {
                await participant.update({ 
                    socketId: socket.id, 
                    isConnected: true,
                    lastActivity: new Date()
                });

                socket.join(roomId);
                socket.emit('reconnected', {
                    roomId,
                    gameState: participant.GameSession.state,
                    currentScore: participant.currentScore
                });

                // Emit current game state based on phase
                // ... (implementation details)
            }

        } catch (error) {
            socket.emit('error', error.message);
        }
    });

    socket.on('disconnect', async (reason) => {
        console.log(`User disconnected: ${socket.user.username} (${reason})`);
        
        clearInterval(heartbeatInterval);
        
        // Update user offline status
        await socket.user.update({ 
            isOnline: false, 
            lastSeen: new Date() 
        });

        // Handle game disconnection
        const participant = await GameParticipant.findOne({
            where: { userId: socket.user.id, socketId: socket.id, isConnected: true },
            include: [{ model: GameSession }]
        });

        if (participant && participant.GameSession) {
            await gameManager.leaveGame(participant.GameSession.roomId, socket.user.id);
        }
    });
});

// Initialize database and start server
async function startServer() {
    try {
        // Sync database
        await sequelize.authenticate();
        console.log('Database connection established successfully.');
        
        await sequelize.sync({ alter: true });
        console.log('Database synchronized.');

        // Clean up expired sessions on startup
        await AuthService.cleanupExpiredSessions();

        // Start server
        server.listen(PORT, () => {
            console.log(`AcroMatch server running on port ${PORT}`);
        });

        // Set up periodic cleanup
        setInterval(async () => {
            await AuthService.cleanupExpiredSessions();
        }, 60 * 60 * 1000); // Every hour

    } catch (error) {
        console.error('Unable to start server:', error);
        process.exit(1);
    }
}

startServer();