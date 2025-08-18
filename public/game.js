class AcroMatchGame {
    constructor() {
        this.sessionToken = localStorage.getItem('sessionToken');
        this.user = JSON.parse(localStorage.getItem('user') || 'null');
        this.socket = null;
        this.currentScreen = 'lobby';
        this.isHost = false;
        this.currentPhase = null;
        this.timer = null;
        this.hasSubmitted = false;
        this.hasVoted = false;
        this.isFaceoffPlayer = false;
        this.reconnectAttempts = 0;
        this.maxReconnectAttempts = 5;
        this.heartbeatInterval = null;
        
        this.init();
    }
    
    async init() {
        // Check authentication
        if (!this.sessionToken || !this.user) {
            window.location.href = 'auth.html';
            return;
        }

        // Validate session
        const isValid = await this.validateSession();
        if (!isValid) {
            window.location.href = 'auth.html';
            return;
        }

        this.initializeElements();
        this.setupEventListeners();
        this.connectSocket();
    }

    async validateSession() {
        try {
            const response = await fetch('api/user/profile', {
                headers: {
                    'Authorization': this.sessionToken
                }
            });

            if (response.ok) {
                const result = await response.json();
                this.user = result.user;
                localStorage.setItem('user', JSON.stringify(this.user));
                return true;
            }
        } catch (error) {
            console.error('Session validation error:', error);
        }

        this.logout();
        return false;
    }

    connectSocket() {
        console.log('Connecting Socket.IO to: /acromatch/');
        this.socket = io('/', {
            path: '/acromatch/socket.io/',
            auth: {
                sessionToken: this.sessionToken
            },
            transports: ['websocket', 'polling'],
            timeout: 20000,
            forceNew: true
        });

        this.setupSocketListeners();
    }

    setupSocketListeners() {
        this.socket.on('connect', () => {
            console.log('Connected to server');
            this.reconnectAttempts = 0;
            this.showConnectionStatus('Connected', 'success');
            this.startHeartbeat();
        });

        this.socket.on('connect_error', (error) => {
            console.error('Connection error:', error);
            this.showConnectionStatus('Connection failed', 'error');
            
            if (error.message === 'Authentication required' || 
                error.message === 'Invalid or expired session') {
                this.logout();
                return;
            }

            this.handleReconnect();
        });

        this.socket.on('disconnect', (reason) => {
            console.log('Disconnected:', reason);
            this.showConnectionStatus('Disconnected', 'warning');
            this.stopHeartbeat();
            
            if (reason === 'io server disconnect') {
                // Server disconnected us, try to reconnect
                this.handleReconnect();
            }
        });

        this.socket.on('error', (message) => {
            this.showError(message);
        });

        this.socket.on('ping', () => {
            this.socket.emit('pong');
        });

        // Game event listeners
        this.socket.on('gameCreated', (data) => {
            console.log('Game created event received:', data);
            this.elements.currentRoom.textContent = data.roomId;
            this.isHost = data.isHost;
            this.updateHostControls();
            this.showRoomInfo();
            this.showScreen('lobby');
            console.log('Updated room info, current screen:', this.currentScreen);
        });

        this.socket.on('joinedGame', (data) => {
            this.elements.currentRoom.textContent = data.roomId;
            this.isHost = data.isHost;
            this.updateHostControls();
            this.showRoomInfo();
            this.showScreen('lobby');
        });

        this.socket.on('playerUpdate', (data) => {
            this.updatePlayersList(data.players);
            this.elements.playerCount.textContent = data.playerCount;
        });

        this.socket.on('submissionPhase', (data) => {
            console.log('Submission phase event received:', data);
            this.startSubmissionPhase(data);
        });

        this.socket.on('votingPhase', (data) => {
            console.log('Voting phase event received:', data);
            this.startVotingPhase(data);
        });

        this.socket.on('results', (data) => {
            this.showResults(data);
        });

        this.socket.on('faceoffPhase', (data) => {
            this.startFaceoffPhase(data);
        });

        this.socket.on('gameWinner', (data) => {
            this.showWinner(data);
        });

        this.socket.on('gameEnded', (data) => {
            this.showError(`Game ended: ${data.reason}`);
            this.resetToLobby();
        });

        this.socket.on('reconnected', (data) => {
            this.showConnectionStatus('Reconnected successfully', 'success');
            // Restore game state based on current phase
            this.restoreGameState(data);
        });

        this.socket.on('submissionReceived', () => {
            this.elements.submitButton.textContent = 'Submitted!';
            this.elements.submitButton.disabled = true;
            this.elements.submissionInput.disabled = true;
            this.hasSubmitted = true;
            this.updateSubmissionStatus('Submission received! Waiting for other players...');
        });

        this.socket.on('voteReceived', () => {
            this.hasVoted = true;
            document.querySelectorAll('.submission-option').forEach(option => {
                option.style.pointerEvents = 'none';
                option.classList.add('voted');
            });
        });
    }

    handleReconnect() {
        if (this.reconnectAttempts >= this.maxReconnectAttempts) {
            this.showError('Unable to reconnect. Please refresh the page.');
            return;
        }

        this.reconnectAttempts++;
        this.showConnectionStatus(`Reconnecting... (${this.reconnectAttempts}/${this.maxReconnectAttempts})`, 'warning');

        setTimeout(() => {
            this.connectSocket();
        }, Math.pow(2, this.reconnectAttempts) * 1000); // Exponential backoff
    }

    startHeartbeat() {
        this.heartbeatInterval = setInterval(() => {
            if (this.socket && this.socket.connected) {
                this.socket.emit('heartbeat', { timestamp: Date.now() });
            }
        }, 30000);
    }

    stopHeartbeat() {
        if (this.heartbeatInterval) {
            clearInterval(this.heartbeatInterval);
            this.heartbeatInterval = null;
        }
    }

    initializeElements() {
        this.elements = {
            // User info
            userInfo: document.getElementById('userInfo'),
            username: document.getElementById('username'),
            userStats: document.getElementById('userStats'),
            logoutButton: document.getElementById('logoutButton'),
            
            // Connection status
            connectionStatus: document.getElementById('connectionStatus'),
            
            // Screens
            lobbyScreen: document.getElementById('lobbyScreen'),
            gameScreen: document.getElementById('gameScreen'),
            
            // Lobby elements
            currentRoom: document.getElementById('currentRoom'),
            playerCount: document.getElementById('playerCount'),
            playersList: document.getElementById('playersList'),
            startGameButton: document.getElementById('startGameButton'),
            createRoomButton: document.getElementById('createRoomButton'),
            joinRoomButton: document.getElementById('joinRoomButton'),
            roomIdInput: document.getElementById('roomIdInput'),
            
            // Game elements
            roundNumber: document.getElementById('roundNumber'),
            gamePhase: document.getElementById('gamePhase'),
            timeRemaining: document.getElementById('timeRemaining'),
            scoresDisplay: document.getElementById('scoresDisplay'),
            
            // Submission phase
            submissionPhase: document.getElementById('submissionPhase'),
            category: document.getElementById('category'),
            acronymLetters: document.getElementById('acronymLetters'),
            submissionInput: document.getElementById('submissionInput'),
            submitButton: document.getElementById('submitButton'),
            submissionStatus: document.getElementById('submissionStatus'),
            
            // Voting phase
            votingPhase: document.getElementById('votingPhase'),
            submissionsList: document.getElementById('submissionsList'),
            
            // Results phase
            resultsPhase: document.getElementById('resultsPhase'),
            resultsDisplay: document.getElementById('resultsDisplay'),
            
            // Faceoff phase
            faceoffPhase: document.getElementById('faceoffPhase'),
            faceoffCategory: document.getElementById('faceoffCategory'),
            faceoffAcronym: document.getElementById('faceoffAcronym'),
            faceoffPlayers: document.getElementById('faceoffPlayers'),
            faceoffInput: document.getElementById('faceoffInput'),
            faceoffSubmitButton: document.getElementById('faceoffSubmitButton'),
            
            // Winner phase
            winnerPhase: document.getElementById('winnerPhase'),
            winnerDisplay: document.getElementById('winnerDisplay'),
            newGameButton: document.getElementById('newGameButton'),
            
            // Error display
            errorDisplay: document.getElementById('errorDisplay')
        };

        // Update user info
        if (this.elements.username) {
            this.elements.username.textContent = this.user.username;
        }
        if (this.elements.userStats) {
            this.elements.userStats.textContent = 
                `Games: ${this.user.gamesPlayed} | Wins: ${this.user.gamesWon} | Score: ${this.user.totalScore}`;
        }
    }

    setupEventListeners() {
        if (this.elements.logoutButton) {
            this.elements.logoutButton.addEventListener('click', () => this.logout());
        }

        if (this.elements.createRoomButton) {
            console.log('Create room button found, adding event listener');
            this.elements.createRoomButton.addEventListener('click', () => {
                console.log('Create room button clicked!');
                this.createRoom();
            });
        } else {
            console.error('Create room button not found!');
        }

        if (this.elements.joinRoomButton) {
            this.elements.joinRoomButton.addEventListener('click', () => this.joinRoom());
        }

        if (this.elements.roomIdInput) {
            this.elements.roomIdInput.addEventListener('keypress', (e) => {
                if (e.key === 'Enter') this.joinRoom();
            });
        }

        if (this.elements.startGameButton) {
            console.log('Start game button found, adding event listener');
            this.elements.startGameButton.addEventListener('click', () => {
                console.log('Start game button clicked!');
                this.startGame();
            });
        } else {
            console.error('Start game button not found!');
        }

        if (this.elements.submitButton) {
            this.elements.submitButton.addEventListener('click', () => this.submitAcro());
        }

        if (this.elements.submissionInput) {
            this.elements.submissionInput.addEventListener('keypress', (e) => {
                if (e.key === 'Enter' && e.ctrlKey) this.submitAcro();
            });
        }

        if (this.elements.newGameButton) {
            this.elements.newGameButton.addEventListener('click', () => this.resetToLobby());
        }
    }

    createRoom() {
        const roomId = this.generateRoomId();
        console.log('Creating room with ID:', roomId);
        this.socket.emit('createGame', { roomId });
    }

    joinRoom() {
        const roomId = this.elements.roomIdInput.value.trim().toUpperCase();
        if (!roomId) {
            this.showError('Please enter a room ID');
            return;
        }
        this.socket.emit('joinGame', { roomId });
    }

    generateRoomId() {
        return Math.random().toString(36).substring(2, 8).toUpperCase();
    }

    startGame() {
        const roomId = this.elements.currentRoom.textContent;
        console.log('Starting game for room:', roomId);
        console.log('Socket connected:', this.socket.connected);
        this.socket.emit('startGame', { roomId });
        console.log('Start game event emitted');
    }

    submitAcro() {
        const submission = this.elements.submissionInput.value.trim();
        
        if (!submission) {
            this.showError('Please enter your acronym expansion');
            return;
        }

        const roomId = this.elements.currentRoom.textContent;
        this.socket.emit('submitAcro', { roomId, submission });
    }

    vote(submissionId) {
        if (this.hasVoted) return;
        
        const roomId = this.elements.currentRoom.textContent;
        this.socket.emit('vote', { roomId, submissionId });
        
        document.querySelectorAll('.submission-option').forEach(option => {
            option.classList.remove('selected');
        });
        
        const selectedOption = document.querySelector(`[data-submission-id="${submissionId}"]`);
        if (selectedOption) {
            selectedOption.classList.add('selected');
        }
    }

    async logout() {
        try {
            await fetch('auth/logout', {
                method: 'POST',
                headers: {
                    'Authorization': this.sessionToken
                }
            });
        } catch (error) {
            console.error('Logout error:', error);
        }

        localStorage.removeItem('sessionToken');
        localStorage.removeItem('user');
        
        if (this.socket) {
            this.socket.disconnect();
        }
        
        window.location.href = '/auth.html';
    }

    showConnectionStatus(message, type) {
        if (!this.elements.connectionStatus) return;
        
        this.elements.connectionStatus.textContent = message;
        this.elements.connectionStatus.className = `connection-status ${type}`;
        
        if (type === 'success') {
            setTimeout(() => {
                this.elements.connectionStatus.textContent = '';
                this.elements.connectionStatus.className = 'connection-status';
            }, 3000);
        }
    }

    showError(message) {
        if (this.elements.errorDisplay) {
            this.elements.errorDisplay.textContent = message;
            this.elements.errorDisplay.style.display = 'block';
            
            setTimeout(() => {
                this.elements.errorDisplay.style.display = 'none';
            }, 5000);
        } else {
            alert(message);
        }
    }

    updateSubmissionStatus(message) {
        if (this.elements.submissionStatus) {
            this.elements.submissionStatus.textContent = message;
        }
    }

    restoreGameState(data) {
        // Implement game state restoration based on current phase
        // This helps with reconnection scenarios
        switch (data.gameState) {
            case 'waiting':
                this.showScreen('lobby');
                break;
            case 'submitting':
                // Restore submission phase if not submitted yet
                break;
            case 'voting':
                // Restore voting phase if not voted yet
                break;
            // ... other states
        }
    }

    // ... (rest of the game methods similar to original but with enhanced error handling and state management)

    showScreen(screenName) {
        document.querySelectorAll('.screen').forEach(screen => {
            screen.classList.remove('active');
        });
        
        if (this.elements[screenName + 'Screen']) {
            this.elements[screenName + 'Screen'].classList.add('active');
        }
        this.currentScreen = screenName;
    }

    updateHostControls() {
        if (this.elements.startGameButton) {
            this.elements.startGameButton.style.display = this.isHost ? 'block' : 'none';
        }
        
        const waitingMessage = document.querySelector('.waiting-message');
        if (waitingMessage) {
            waitingMessage.style.display = this.isHost ? 'none' : 'block';
        }
    }

    updatePlayersList(players) {
        if (!this.elements.playersList) return;
        
        this.elements.playersList.innerHTML = '';
        players.forEach(playerName => {
            const li = document.createElement('li');
            li.textContent = playerName;
            if (playerName === this.user.username) {
                li.classList.add('current-user');
            }
            this.elements.playersList.appendChild(li);
        });
    }

    showRoomInfo() {
        const roomInfo = document.getElementById('roomInfo');
        console.log('showRoomInfo called, roomInfo element:', roomInfo);
        if (roomInfo) {
            roomInfo.style.display = 'block';
            console.log('Room info displayed');
        } else {
            console.error('roomInfo element not found');
        }
    }

    startSubmissionPhase(data) {
        console.log('Starting submission phase with data:', data);
        this.showScreen('game');
        console.log('Switched to game screen');
        this.showPhase('submission');
        console.log('Switched to submission phase');
        
        this.elements.roundNumber.textContent = `Round ${data.round}`;
        this.elements.gamePhase.textContent = 'Submission Phase';
        this.elements.category.textContent = data.category;
        this.elements.acronymLetters.textContent = data.acronym;
        
        this.elements.submissionInput.value = '';
        this.elements.submissionInput.disabled = false;
        this.elements.submitButton.disabled = false;
        this.elements.submitButton.textContent = 'Submit';
        this.hasSubmitted = false;
        this.updateSubmissionStatus('');
        
        this.startTimer(data.timeLimit);
    }
    
    startVotingPhase(data) {
        this.showPhase('voting');
        this.elements.gamePhase.textContent = 'Voting Phase';
        
        this.elements.submissionsList.innerHTML = '';
        this.hasVoted = false;
        
        data.submissions.forEach(submission => {
            const div = document.createElement('div');
            div.className = 'submission-option';
            div.setAttribute('data-submission-id', submission.id);
            div.textContent = submission.text;
            div.addEventListener('click', () => this.vote(submission.id));
            this.elements.submissionsList.appendChild(div);
        });
        
        this.startTimer(30);
    }
    
    showResults(data) {
        this.showPhase('results');
        this.elements.gamePhase.textContent = 'Results';
        
        this.elements.resultsDisplay.innerHTML = '';
        
        data.results.forEach(result => {
            const div = document.createElement('div');
            div.className = `result-item ${result.winner ? 'winner' : ''}`;
            
            div.innerHTML = `
                <div>
                    <strong>${result.player}:</strong> "${result.text}"
                </div>
                <div class="result-votes">${result.votes} vote${result.votes !== 1 ? 's' : ''}</div>
            `;
            
            this.elements.resultsDisplay.appendChild(div);
        });
        
        this.updateScores(data.scores);
        this.clearTimer();
    }
    
    startFaceoffPhase(data) {
        this.showPhase('faceoff');
        this.elements.gamePhase.textContent = 'Final Faceoff';
        
        this.elements.faceoffCategory.textContent = data.category;
        this.elements.faceoffAcronym.textContent = data.acronym;
        this.elements.faceoffPlayers.textContent = data.players.join(' vs ');
        
        const currentPlayerName = this.user.username;
        this.isFaceoffPlayer = data.players.includes(currentPlayerName);
        
        if (this.isFaceoffPlayer) {
            this.elements.faceoffSubmission.style.display = 'block';
            this.elements.faceoffVoting.style.display = 'none';
            this.elements.faceoffInput.value = '';
            this.elements.faceoffInput.disabled = false;
            this.elements.faceoffSubmitButton.disabled = false;
            this.elements.faceoffSubmitButton.textContent = 'Submit Final Answer';
        } else {
            this.elements.faceoffSubmission.style.display = 'none';
            this.elements.faceoffVoting.style.display = 'block';
            this.elements.faceoffSubmissionsList.innerHTML = '<p>Waiting for faceoff submissions...</p>';
        }
        
        this.startTimer(120);
    }
    
    showWinner(data) {
        this.showPhase('winner');
        this.elements.gamePhase.textContent = 'Game Complete';
        
        this.elements.winnerDisplay.innerHTML = `
            <div class="winner-display">
                <h3>🏆 CHAMPION 🏆</h3>
                <div class="winner-name">${data.winner}</div>
                <h4>Final Scores:</h4>
                <div class="final-scores">
                    ${Object.entries(data.finalScores)
                        .sort((a, b) => b[1] - a[1])
                        .map(([player, score]) => `<div>${player}: ${score} points</div>`)
                        .join('')}
                </div>
            </div>
        `;
        
        this.clearTimer();
    }
    
    resetToLobby() {
        this.showScreen('lobby');
        this.clearTimer();
        this.hasSubmitted = false;
        this.hasVoted = false;
        this.isFaceoffPlayer = false;
    }
    
    showPhase(phaseName) {
        console.log('showPhase called with:', phaseName);
        document.querySelectorAll('.phase').forEach(phase => {
            phase.style.display = 'none';
        });
        
        const phaseElement = this.elements[phaseName + 'Phase'];
        console.log('Phase element:', phaseElement);
        if (phaseElement) {
            phaseElement.style.display = 'block';
            console.log('Set phase display to block:', phaseName + 'Phase');
        } else {
            console.error('Phase element not found:', phaseName + 'Phase');
        }
        this.currentPhase = phaseName;
    }
    
    updateScores(scores) {
        if (!this.elements.scoresDisplay) return;
        
        this.elements.scoresDisplay.innerHTML = '';
        
        Object.entries(scores)
            .sort((a, b) => b[1] - a[1])
            .forEach(([player, score]) => {
                const div = document.createElement('div');
                div.className = 'score-item';
                div.textContent = `${player}: ${score}`;
                this.elements.scoresDisplay.appendChild(div);
            });
    }
    
    startTimer(seconds) {
        this.clearTimer();
        
        let timeLeft = seconds;
        if (this.elements.timeRemaining) {
            this.elements.timeRemaining.textContent = this.formatTime(timeLeft);
        }
        
        this.timer = setInterval(() => {
            timeLeft--;
            if (this.elements.timeRemaining) {
                this.elements.timeRemaining.textContent = this.formatTime(timeLeft);
            }
            
            if (timeLeft <= 0) {
                this.clearTimer();
            }
        }, 1000);
    }
    
    clearTimer() {
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
        }
        if (this.elements.timeRemaining) {
            this.elements.timeRemaining.textContent = '--';
        }
    }
    
    formatTime(seconds) {
        const mins = Math.floor(seconds / 60);
        const secs = seconds % 60;
        return `${mins}:${secs.toString().padStart(2, '0')}`;
    }
}

// Initialize the enhanced game when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    new AcroMatchGame();
});