const { GameSession, GameParticipant, GameRound, User, Submission } = require('./models');
const { v4: uuidv4 } = require('uuid');

const GAME_STATES = {
    WAITING: 'waiting',
    SUBMITTING: 'submitting',
    VOTING: 'voting',
    RESULTS: 'results',
    FACEOFF: 'faceoff',
    FINISHED: 'finished'
};

const CATEGORIES = [
    'Sports', 'Food & Drink', 'Movies & TV', 'Music', 'Technology', 'Travel',
    'Animals', 'Science', 'History', 'Literature', 'Current Events', 'Fashion',
    'Weather', 'Celebrities', 'Video Games', 'Education', 'Health', 'Politics',
    'Art', 'Comedy', 'Horror', 'Romance', 'Adventure', 'Mystery'
];

class GameManager {
    constructor(io) {
        this.io = io;
        this.activeGames = new Map(); // In-memory cache for performance
        this.heartbeatInterval = 30000; // 30 seconds
        this.setupHeartbeat();
    }

    generateAcronym() {
        const length = Math.floor(Math.random() * 5) + 3; // 3-7 letters
        const letters = 'ABCDEFGHIJKLMNOPRSTUVWYZ'; // Removed Q and X for easier gameplay
        let acronym = '';
        
        for (let i = 0; i < length; i++) {
            acronym += letters.charAt(Math.floor(Math.random() * letters.length));
        }
        
        return acronym;
    }

    getRandomCategory() {
        return CATEGORIES[Math.floor(Math.random() * CATEGORIES.length)];
    }

    async createGame(hostId, roomId) {
        try {
            // Check if room already exists
            const existingGame = await GameSession.findOne({ 
                where: { roomId, isActive: true } 
            });
            
            if (existingGame) {
                throw new Error('Room already exists');
            }

            const gameSession = await GameSession.create({
                roomId,
                hostId,
                state: GAME_STATES.WAITING,
                gameData: {
                    submissions: {},
                    votes: {},
                    scores: {},
                    timeouts: {},
                    lastActivity: new Date()
                }
            });

            // Add host as participant
            await this.joinGame(gameSession.id, hostId, null);

            // Cache in memory
            this.activeGames.set(roomId, {
                session: gameSession,
                participants: new Map(),
                timers: new Map(),
                lastActivity: new Date()
            });

            return gameSession;
        } catch (error) {
            console.error('Error creating game:', error);
            throw error;
        }
    }

    async joinGame(gameSessionId, userId, socketId) {
        try {
            const gameSession = await GameSession.findByPk(gameSessionId, {
                include: [{ model: GameParticipant, include: [{ model: User }] }]
            });

            if (!gameSession) {
                throw new Error('Game not found');
            }

            if (!gameSession.isActive) {
                throw new Error('Game is no longer active');
            }

            // Check if already participant
            let participant = await GameParticipant.findOne({
                where: { gameSessionId, userId }
            });

            if (participant) {
                // Reconnecting player
                await participant.update({
                    socketId,
                    isConnected: true,
                    lastActivity: new Date()
                });
            } else {
                // New player
                if (gameSession.GameParticipants.length >= gameSession.maxPlayers) {
                    throw new Error('Game is full');
                }

                participant = await GameParticipant.create({
                    gameSessionId,
                    userId,
                    socketId,
                    isConnected: true
                });
            }

            // Update cache
            const cachedGame = this.activeGames.get(gameSession.roomId);
            if (cachedGame) {
                cachedGame.participants.set(userId, participant);
                cachedGame.lastActivity = new Date();
            }

            return participant;
        } catch (error) {
            console.error('Error joining game:', error);
            throw error;
        }
    }

    async leaveGame(roomId, userId) {
        try {
            const gameSession = await GameSession.findOne({
                where: { roomId, isActive: true }
            });

            if (!gameSession) {
                return;
            }

            const participant = await GameParticipant.findOne({
                where: { gameSessionId: gameSession.id, userId }
            });

            if (participant) {
                await participant.update({ isConnected: false });
            }

            // Update cache
            const cachedGame = this.activeGames.get(roomId);
            if (cachedGame) {
                cachedGame.participants.delete(userId);
                
                // If host left and game hasn't started, transfer host
                if (gameSession.hostId === userId && gameSession.state === GAME_STATES.WAITING) {
                    const remainingParticipants = await GameParticipant.findAll({
                        where: { gameSessionId: gameSession.id, isConnected: true }
                    });

                    if (remainingParticipants.length > 0) {
                        await gameSession.update({ hostId: remainingParticipants[0].userId });
                    }
                }

                // If no connected players, end game
                const connectedCount = await GameParticipant.count({
                    where: { gameSessionId: gameSession.id, isConnected: true }
                });

                if (connectedCount === 0) {
                    await this.endGame(roomId, 'No players remaining');
                }
            }
        } catch (error) {
            console.error('Error leaving game:', error);
        }
    }

    async startGame(roomId, hostId) {
        try {
            const gameSession = await GameSession.findOne({
                where: { roomId, isActive: true }
            });

            if (!gameSession) {
                throw new Error('Game not found');
            }

            if (gameSession.hostId !== hostId) {
                throw new Error('Only host can start the game');
            }

            if (gameSession.state !== GAME_STATES.WAITING) {
                throw new Error('Game already started');
            }

            const connectedParticipants = await GameParticipant.findAll({
                where: { gameSessionId: gameSession.id, isConnected: true }
            });

            if (connectedParticipants.length < 2) {
                throw new Error('Need at least 2 players to start');
            }

            await gameSession.update({ 
                state: GAME_STATES.SUBMITTING,
                startedAt: new Date()
            });

            await this.startSubmissionPhase(roomId);
            return true;
        } catch (error) {
            console.error('Error starting game:', error);
            throw error;
        }
    }

    async startSubmissionPhase(roomId) {
        try {
            console.log('Starting submission phase for room:', roomId);
            console.log('activeGames has room:', this.activeGames.has(roomId));
            const gameSession = await GameSession.findOne({
                where: { roomId, isActive: true }
            });

            if (!gameSession) return;

            const round = gameSession.round + 1;
            const acronym = this.generateAcronym();
            const category = this.getRandomCategory();
            const timeLimit = acronym.length <= 5 ? 90 : 120;

            await gameSession.update({
                round,
                currentAcronym: acronym,
                currentCategory: category,
                state: GAME_STATES.SUBMITTING
            });

            // Reset participant states
            await GameParticipant.update(
                { hasSubmitted: false, hasVoted: false },
                { where: { gameSessionId: gameSession.id } }
            );

            // Create round record
            const gameRound = await GameRound.create({
                gameSessionId: gameSession.id,
                roundNumber: round,
                acronym,
                category
            });

            // Update cache
            const cachedGame = this.activeGames.get(roomId);
            if (cachedGame) {
                cachedGame.session = gameSession;
                cachedGame.lastActivity = new Date();
            }

            // Emit to all participants
            this.io.to(roomId).emit('submissionPhase', {
                acronym,
                category,
                timeLimit,
                round
            });

            // Set timer for voting phase
            console.log(`Setting submission phase timer for ${timeLimit} seconds for room ${roomId}`);
            this.setGameTimer(roomId, 'submissionPhase', timeLimit * 1000, () => {
                console.log(`Submission phase timer expired for room ${roomId}, starting voting phase`);
                this.startVotingPhase(roomId);
            });

        } catch (error) {
            console.error('Error starting submission phase:', error);
        }
    }

    async submitAcro(roomId, userId, submission) {
        try {
            const gameSession = await GameSession.findOne({
                where: { roomId, isActive: true }
            });

            if (!gameSession || gameSession.state !== GAME_STATES.SUBMITTING) {
                throw new Error('Not accepting submissions');
            }

            const participant = await GameParticipant.findOne({
                where: { gameSessionId: gameSession.id, userId, isConnected: true },
                include: [{ model: User, attributes: ['username'] }]
            });

            if (!participant) {
                throw new Error('Player not in game');
            }

            console.log(`Submission received - Room: ${roomId}, Player: ${participant.User.username}, Text: "${submission}"`);

            if (participant.hasSubmitted) {
                throw new Error('Already submitted');
            }

            // Create submission record
            await Submission.create({
                gameSessionId: gameSession.id,
                userId: userId,
                roundNumber: gameSession.round,
                acronym: gameSession.currentAcronym,
                category: gameSession.currentCategory,
                text: submission.trim()
            });

            await participant.update({ hasSubmitted: true, lastActivity: new Date() });
            console.log(`Submission saved for user ${participant.User.username} (${userId}) in room ${roomId}`);

            // Check if all players submitted
            const totalParticipants = await GameParticipant.count({
                where: { gameSessionId: gameSession.id, isConnected: true }
            });

            const submittedCount = await GameParticipant.count({
                where: { gameSessionId: gameSession.id, isConnected: true, hasSubmitted: true }
            });

            if (submittedCount === totalParticipants) {
                this.clearGameTimer(roomId, 'submissionPhase');
                this.startVotingPhase(roomId);
            }

            return true;
        } catch (error) {
            console.error('Error submitting acro:', error);
            throw error;
        }
    }

    async startVotingPhase(roomId) {
        try {
            console.log(`Starting voting phase for room ${roomId}`);
            const gameSession = await GameSession.findOne({
                where: { roomId, isActive: true }
            });

            if (!gameSession) {
                console.error(`No active game session found for room ${roomId}`);
                return;
            }

            // Get submissions for this round
            const submissions = await Submission.findAll({
                where: { 
                    gameSessionId: gameSession.id, 
                    roundNumber: gameSession.round 
                },
                include: [{ model: User, attributes: ['username'] }]
            });

            console.log(`Found ${submissions.length} submissions for voting in room ${roomId}`);
            if (submissions.length < 2) {
                console.log(`Not enough submissions (${submissions.length}), restarting submission phase`);
                await this.startSubmissionPhase(roomId);
                return;
            }

            await gameSession.update({ state: GAME_STATES.VOTING });

            // Create anonymous submission list
            const anonymousSubmissions = submissions.map((submission, index) => ({
                id: index,
                text: submission.text,
                userId: submission.userId // Keep for internal tracking
            }));

            console.log(`Emitting voting phase to room ${roomId} with ${anonymousSubmissions.length} submissions`);
            // Emit to participants
            this.io.to(roomId).emit('votingPhase', {
                submissions: anonymousSubmissions.map(s => ({ id: s.id, text: s.text }))
            });
            console.log(`Voting phase event emitted for room ${roomId}`);

            // Set timer for results
            this.setGameTimer(roomId, 'votingPhase', 30000, () => {
                this.calculateResults(roomId);
            });

        } catch (error) {
            console.error('Error starting voting phase:', error);
        }
    }

    async vote(roomId, userId, submissionId) {
        try {
            const gameSession = await GameSession.findOne({
                where: { roomId, isActive: true }
            });

            if (!gameSession || gameSession.state !== GAME_STATES.VOTING) {
                throw new Error('Not accepting votes');
            }

            const participant = await GameParticipant.findOne({
                where: { gameSessionId: gameSession.id, userId, isConnected: true }
            });

            if (!participant || participant.hasVoted) {
                throw new Error('Cannot vote');
            }

            // Get submissions for this round to validate vote
            const submissions = await Submission.findAll({
                where: { 
                    gameSessionId: gameSession.id, 
                    roundNumber: gameSession.round 
                }
            });

            // Validate submission ID
            if (submissionId < 0 || submissionId >= submissions.length) {
                throw new Error('Invalid submission');
            }

            const targetSubmission = submissions[submissionId];
            if (targetSubmission.userId === userId) {
                throw new Error('Cannot vote for your own submission');
            }

            // Get current round to record vote
            const currentRound = await GameRound.findOne({
                where: { 
                    gameSessionId: gameSession.id, 
                    roundNumber: gameSession.round 
                }
            });

            // Record vote
            const votes = currentRound.votes || {};
            votes[userId] = submissionId;

            await currentRound.update({ votes });
            await participant.update({ hasVoted: true, lastActivity: new Date() });

            // Check if all voted
            const totalParticipants = await GameParticipant.count({
                where: { gameSessionId: gameSession.id, isConnected: true }
            });

            const votedCount = await GameParticipant.count({
                where: { gameSessionId: gameSession.id, isConnected: true, hasVoted: true }
            });

            if (votedCount === totalParticipants) {
                this.clearGameTimer(roomId, 'votingPhase');
                this.calculateResults(roomId);
            }

            return true;
        } catch (error) {
            console.error('Error voting:', error);
            throw error;
        }
    }

    async calculateResults(roomId) {
        try {
            const gameSession = await GameSession.findOne({
                where: { roomId, isActive: true },
                include: [{ model: GameParticipant, include: [{ model: User }] }]
            });

            if (!gameSession) return;

            const currentRound = await GameRound.findOne({
                where: { 
                    gameSessionId: gameSession.id, 
                    roundNumber: gameSession.round 
                }
            });

            if (!currentRound) return;

            // Get submissions for this round
            const submissions = await Submission.findAll({
                where: { 
                    gameSessionId: gameSession.id, 
                    roundNumber: gameSession.round 
                },
                include: [{ model: User, attributes: ['username'] }]
            });

            const votes = currentRound.votes || {};

            // Count votes for each submission
            const voteCounts = {};
            Object.values(votes).forEach(submissionId => {
                const submissionIndex = parseInt(submissionId);
                const submission = submissions[submissionIndex];
                if (submission) {
                    const userId = submission.userId;
                    voteCounts[userId] = (voteCounts[userId] || 0) + 1;
                }
            });

            // Find winners (most votes)
            const maxVotes = Math.max(...Object.values(voteCounts), 0);
            const winners = Object.keys(voteCounts).filter(userId => voteCounts[userId] === maxVotes);

            // Update participant scores
            for (const winnerId of winners) {
                const participant = await GameParticipant.findOne({
                    where: { gameSessionId: gameSession.id, userId: winnerId }
                });
                if (participant) {
                    await participant.update({ 
                        currentScore: participant.currentScore + maxVotes 
                    });
                }
            }

            // Update round with results
            await currentRound.update({ 
                votes,
                winners,
                endedAt: new Date()
            });

            await gameSession.update({ state: GAME_STATES.RESULTS });

            // Prepare results for client
            const results = submissions.map(submission => {
                return {
                    player: submission.User.username,
                    text: submission.text,
                    votes: voteCounts[submission.userId] || 0,
                    winner: winners.includes(submission.userId)
                };
            });

            const scores = {};
            gameSession.GameParticipants.forEach(p => {
                scores[p.User.username] = p.currentScore;
            });

            this.io.to(roomId).emit('results', { results, scores });

            // Check for game end condition
            const topScore = Math.max(...gameSession.GameParticipants.map(p => p.currentScore));
            if (topScore >= gameSession.targetScore) {
                const topPlayers = gameSession.GameParticipants
                    .filter(p => p.currentScore === topScore)
                    .slice(0, 2);

                if (topPlayers.length >= 2) {
                    setTimeout(() => this.startFaceoff(roomId, topPlayers), 5000);
                } else {
                    setTimeout(() => this.endGame(roomId, 'Game completed'), 5000);
                }
            } else {
                setTimeout(() => this.startSubmissionPhase(roomId), 5000);
            }

        } catch (error) {
            console.error('Error calculating results:', error);
        }
    }

    async startFaceoff(roomId, topPlayers) {
        // Implementation similar to previous but with DB persistence
        // ... (truncated for brevity, but would include full faceoff logic)
    }

    async endGame(roomId, reason = 'Game ended') {
        try {
            const gameSession = await GameSession.findOne({
                where: { roomId, isActive: true }
            });

            if (!gameSession) return;

            await gameSession.update({ 
                state: GAME_STATES.FINISHED,
                isActive: false,
                endedAt: new Date()
            });

            // Update user statistics
            const participants = await GameParticipant.findAll({
                where: { gameSessionId: gameSession.id },
                include: [{ model: User }]
            });

            for (const participant of participants) {
                await participant.User.update({
                    gamesPlayed: participant.User.gamesPlayed + 1,
                    totalScore: participant.User.totalScore + participant.currentScore
                });
            }

            this.clearAllGameTimers(roomId);
            this.activeGames.delete(roomId);

            this.io.to(roomId).emit('gameEnded', { reason });

        } catch (error) {
            console.error('Error ending game:', error);
        }
    }

    setGameTimer(roomId, phase, delay, callback) {
        const cachedGame = this.activeGames.get(roomId);
        console.log(`setGameTimer: roomId=${roomId}, phase=${phase}, cachedGame exists:`, !!cachedGame);
        if (cachedGame) {
            this.clearGameTimer(roomId, phase);
            cachedGame.timers.set(phase, setTimeout(callback, delay));
            console.log(`Timer set for ${phase} phase, will expire in ${delay}ms`);
        } else {
            console.error(`No cached game found for room ${roomId}, cannot set timer`);
        }
    }

    clearGameTimer(roomId, phase) {
        const cachedGame = this.activeGames.get(roomId);
        if (cachedGame && cachedGame.timers.has(phase)) {
            clearTimeout(cachedGame.timers.get(phase));
            cachedGame.timers.delete(phase);
        }
    }

    clearAllGameTimers(roomId) {
        const cachedGame = this.activeGames.get(roomId);
        if (cachedGame) {
            cachedGame.timers.forEach(timer => clearTimeout(timer));
            cachedGame.timers.clear();
        }
    }

    setupHeartbeat() {
        setInterval(async () => {
            await this.cleanupInactiveGames();
        }, this.heartbeatInterval);
    }

    async cleanupInactiveGames() {
        try {
            const cutoffTime = new Date(Date.now() - 10 * 60 * 1000); // 10 minutes

            const inactiveGames = await GameSession.findAll({
                where: {
                    isActive: true,
                    updatedAt: { [require('sequelize').Op.lt]: cutoffTime }
                }
            });

            for (const game of inactiveGames) {
                await this.endGame(game.roomId, 'Game timed out due to inactivity');
            }

        } catch (error) {
            console.error('Error cleaning up inactive games:', error);
        }
    }
}

module.exports = { GameManager, GAME_STATES };