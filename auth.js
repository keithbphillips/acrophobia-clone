const Joi = require('joi');
const { User, UserSession } = require('./models');
const { v4: uuidv4 } = require('uuid');

const registerSchema = Joi.object({
    username: Joi.string().alphanum().min(3).max(20).required(),
    password: Joi.string().min(6).max(100).required(),
    email: Joi.string().email().optional()
});

const loginSchema = Joi.object({
    username: Joi.string().alphanum().min(3).max(20).required(),
    password: Joi.string().min(6).max(100).required()
});

class AuthService {
    static async register(userData) {
        const { error, value } = registerSchema.validate(userData);
        if (error) {
            throw new Error(`Validation error: ${error.details[0].message}`);
        }

        const existingUser = await User.findOne({ where: { username: value.username } });
        if (existingUser) {
            throw new Error('Username already exists');
        }

        const user = await User.create(value);
        return { id: user.id, username: user.username, email: user.email };
    }

    static async login(loginData, ipAddress, userAgent) {
        const { error, value } = loginSchema.validate(loginData);
        if (error) {
            throw new Error(`Validation error: ${error.details[0].message}`);
        }

        const user = await User.findOne({ where: { username: value.username } });
        if (!user) {
            throw new Error('Invalid credentials');
        }

        const isValidPassword = await user.validatePassword(value.password);
        if (!isValidPassword) {
            throw new Error('Invalid credentials');
        }

        // Deactivate old sessions
        await UserSession.update(
            { isActive: false },
            { where: { userId: user.id, isActive: true } }
        );

        // Create new session
        const sessionToken = uuidv4();
        const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

        const session = await UserSession.create({
            userId: user.id,
            sessionToken,
            ipAddress,
            userAgent,
            expiresAt
        });

        // Update user online status
        await user.update({ 
            isOnline: true, 
            lastSeen: new Date() 
        });

        return {
            user: { id: user.id, username: user.username, email: user.email },
            sessionToken,
            expiresAt
        };
    }

    static async validateSession(sessionToken) {
        const session = await UserSession.findOne({
            where: { 
                sessionToken, 
                isActive: true,
                expiresAt: { [require('sequelize').Op.gt]: new Date() }
            },
            include: [{ model: User }]
        });

        if (!session) {
            return null;
        }

        // Update last activity
        await session.update({ lastActivity: new Date() });
        await session.User.update({ lastSeen: new Date() });

        return {
            user: session.User,
            session
        };
    }

    static async logout(sessionToken) {
        const session = await UserSession.findOne({
            where: { sessionToken, isActive: true },
            include: [{ model: User }]
        });

        if (session) {
            await session.update({ isActive: false });
            await session.User.update({ isOnline: false });
        }
    }

    static async updateSocketId(sessionToken, socketId) {
        const session = await UserSession.findOne({
            where: { sessionToken, isActive: true }
        });

        if (session) {
            await session.update({ socketId });
        }
    }

    static async cleanupExpiredSessions() {
        const expiredSessions = await UserSession.findAll({
            where: {
                isActive: true,
                expiresAt: { [require('sequelize').Op.lt]: new Date() }
            },
            include: [{ model: User }]
        });

        for (const session of expiredSessions) {
            await session.update({ isActive: false });
            await session.User.update({ isOnline: false });
        }

        console.log(`Cleaned up ${expiredSessions.length} expired sessions`);
    }

    static async getUserSessions(userId) {
        return await UserSession.findAll({
            where: { userId, isActive: true },
            order: [['lastActivity', 'DESC']]
        });
    }
}

// Middleware for protecting Socket.IO connections
const authenticateSocket = async (socket, next) => {
    try {
        const sessionToken = socket.handshake.auth?.sessionToken || socket.handshake.headers?.authorization;
        
        if (!sessionToken) {
            return next(new Error('Authentication required'));
        }

        const auth = await AuthService.validateSession(sessionToken);
        if (!auth) {
            return next(new Error('Invalid or expired session'));
        }

        socket.user = auth.user;
        socket.session = auth.session;
        
        // Update socket ID in session
        await AuthService.updateSocketId(sessionToken, socket.id);
        
        next();
    } catch (error) {
        console.error('Socket authentication error:', error);
        next(new Error('Authentication failed'));
    }
};

// Express middleware for protecting HTTP routes
const authenticateHttp = async (req, res, next) => {
    try {
        const sessionToken = req.headers.authorization || req.session.sessionToken;
        
        if (!sessionToken) {
            return res.status(401).json({ error: 'Authentication required' });
        }

        const auth = await AuthService.validateSession(sessionToken);
        if (!auth) {
            return res.status(401).json({ error: 'Invalid or expired session' });
        }

        req.user = auth.user;
        req.userSession = auth.session;
        next();
    } catch (error) {
        console.error('HTTP authentication error:', error);
        res.status(500).json({ error: 'Authentication failed' });
    }
};

module.exports = {
    AuthService,
    authenticateSocket,
    authenticateHttp,
    registerSchema,
    loginSchema
};