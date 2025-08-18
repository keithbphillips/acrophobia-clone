const { Sequelize, DataTypes } = require('sequelize');
const bcrypt = require('bcrypt');

const sequelize = new Sequelize({
    dialect: 'sqlite',
    storage: 'acrophobia.db',
    logging: process.env.NODE_ENV === 'development' ? console.log : false
});

const User = sequelize.define('User', {
    id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true
    },
    username: {
        type: DataTypes.STRING,
        allowNull: false,
        unique: true,
        validate: {
            len: [3, 20],
            isAlphanumeric: true
        }
    },
    password: {
        type: DataTypes.STRING,
        allowNull: false,
        validate: {
            len: [6, 100]
        }
    },
    email: {
        type: DataTypes.STRING,
        allowNull: true,
        validate: {
            isEmail: true
        }
    },
    isOnline: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    lastSeen: {
        type: DataTypes.DATE,
        defaultValue: DataTypes.NOW
    },
    gamesPlayed: {
        type: DataTypes.INTEGER,
        defaultValue: 0
    },
    gamesWon: {
        type: DataTypes.INTEGER,
        defaultValue: 0
    },
    totalScore: {
        type: DataTypes.INTEGER,
        defaultValue: 0
    }
}, {
    hooks: {
        beforeCreate: async (user) => {
            user.password = await bcrypt.hash(user.password, 12);
        },
        beforeUpdate: async (user) => {
            if (user.changed('password')) {
                user.password = await bcrypt.hash(user.password, 12);
            }
        }
    }
});

User.prototype.validatePassword = async function(password) {
    return await bcrypt.compare(password, this.password);
};

const GameSession = sequelize.define('GameSession', {
    id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true
    },
    roomId: {
        type: DataTypes.STRING,
        allowNull: false,
        unique: true
    },
    hostId: {
        type: DataTypes.UUID,
        allowNull: false,
        references: {
            model: User,
            key: 'id'
        }
    },
    state: {
        type: DataTypes.ENUM('waiting', 'submitting', 'voting', 'results', 'faceoff', 'finished'),
        defaultValue: 'waiting'
    },
    round: {
        type: DataTypes.INTEGER,
        defaultValue: 0
    },
    currentAcronym: {
        type: DataTypes.STRING,
        allowNull: true
    },
    currentCategory: {
        type: DataTypes.STRING,
        allowNull: true
    },
    gameData: {
        type: DataTypes.JSON,
        allowNull: true
    },
    maxPlayers: {
        type: DataTypes.INTEGER,
        defaultValue: 11
    },
    targetScore: {
        type: DataTypes.INTEGER,
        defaultValue: 30
    },
    isActive: {
        type: DataTypes.BOOLEAN,
        defaultValue: true
    },
    startedAt: {
        type: DataTypes.DATE,
        allowNull: true
    },
    endedAt: {
        type: DataTypes.DATE,
        allowNull: true
    }
});

const GameParticipant = sequelize.define('GameParticipant', {
    id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true
    },
    gameSessionId: {
        type: DataTypes.UUID,
        allowNull: false,
        references: {
            model: GameSession,
            key: 'id'
        }
    },
    userId: {
        type: DataTypes.UUID,
        allowNull: false,
        references: {
            model: User,
            key: 'id'
        }
    },
    socketId: {
        type: DataTypes.STRING,
        allowNull: true
    },
    isConnected: {
        type: DataTypes.BOOLEAN,
        defaultValue: true
    },
    currentScore: {
        type: DataTypes.INTEGER,
        defaultValue: 0
    },
    joinedAt: {
        type: DataTypes.DATE,
        defaultValue: DataTypes.NOW
    },
    lastActivity: {
        type: DataTypes.DATE,
        defaultValue: DataTypes.NOW
    },
    hasSubmitted: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    hasVoted: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    }
});

const GameRound = sequelize.define('GameRound', {
    id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true
    },
    gameSessionId: {
        type: DataTypes.UUID,
        allowNull: false,
        references: {
            model: GameSession,
            key: 'id'
        }
    },
    roundNumber: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    acronym: {
        type: DataTypes.STRING,
        allowNull: false
    },
    category: {
        type: DataTypes.STRING,
        allowNull: false
    },
    submissions: {
        type: DataTypes.JSON,
        allowNull: true
    },
    votes: {
        type: DataTypes.JSON,
        allowNull: true
    },
    winners: {
        type: DataTypes.JSON,
        allowNull: true
    },
    startedAt: {
        type: DataTypes.DATE,
        defaultValue: DataTypes.NOW
    },
    endedAt: {
        type: DataTypes.DATE,
        allowNull: true
    }
});

const Submission = sequelize.define('Submission', {
    id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true
    },
    gameSessionId: {
        type: DataTypes.UUID,
        allowNull: false,
        references: {
            model: GameSession,
            key: 'id'
        }
    },
    userId: {
        type: DataTypes.UUID,
        allowNull: false,
        references: {
            model: User,
            key: 'id'
        }
    },
    roundNumber: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    acronym: {
        type: DataTypes.STRING,
        allowNull: false
    },
    category: {
        type: DataTypes.STRING,
        allowNull: false
    },
    text: {
        type: DataTypes.TEXT,
        allowNull: false
    },
    submittedAt: {
        type: DataTypes.DATE,
        defaultValue: DataTypes.NOW
    }
});

const UserSession = sequelize.define('UserSession', {
    id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true
    },
    userId: {
        type: DataTypes.UUID,
        allowNull: false,
        references: {
            model: User,
            key: 'id'
        }
    },
    sessionToken: {
        type: DataTypes.STRING,
        allowNull: false,
        unique: true
    },
    socketId: {
        type: DataTypes.STRING,
        allowNull: true
    },
    ipAddress: {
        type: DataTypes.STRING,
        allowNull: true
    },
    userAgent: {
        type: DataTypes.TEXT,
        allowNull: true
    },
    isActive: {
        type: DataTypes.BOOLEAN,
        defaultValue: true
    },
    lastActivity: {
        type: DataTypes.DATE,
        defaultValue: DataTypes.NOW
    },
    expiresAt: {
        type: DataTypes.DATE,
        allowNull: false
    }
});

// Associations
User.hasMany(GameSession, { foreignKey: 'hostId' });
GameSession.belongsTo(User, { foreignKey: 'hostId', as: 'host' });

User.hasMany(GameParticipant, { foreignKey: 'userId' });
GameParticipant.belongsTo(User, { foreignKey: 'userId' });

GameSession.hasMany(GameParticipant, { foreignKey: 'gameSessionId' });
GameParticipant.belongsTo(GameSession, { foreignKey: 'gameSessionId' });

GameSession.hasMany(GameRound, { foreignKey: 'gameSessionId' });
GameRound.belongsTo(GameSession, { foreignKey: 'gameSessionId' });

GameSession.hasMany(Submission, { foreignKey: 'gameSessionId' });
Submission.belongsTo(GameSession, { foreignKey: 'gameSessionId' });

User.hasMany(Submission, { foreignKey: 'userId' });
Submission.belongsTo(User, { foreignKey: 'userId' });

User.hasMany(UserSession, { foreignKey: 'userId' });
UserSession.belongsTo(User, { foreignKey: 'userId' });

module.exports = {
    sequelize,
    User,
    GameSession,
    GameParticipant,
    GameRound,
    Submission,
    UserSession
};