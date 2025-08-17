class AcrophobiaGame {
    constructor() {
        this.socket = io();
        this.currentScreen = 'login';
        this.isHost = false;
        this.currentPhase = null;
        this.timer = null;
        this.hasSubmitted = false;
        this.hasVoted = false;
        this.isFaceoffPlayer = false;
        
        this.initializeElements();
        this.setupEventListeners();
        this.setupSocketListeners();
    }
    
    initializeElements() {
        this.elements = {
            // Screens
            loginScreen: document.getElementById('loginScreen'),
            lobbyScreen: document.getElementById('lobbyScreen'),
            gameScreen: document.getElementById('gameScreen'),
            
            // Login elements
            playerNameInput: document.getElementById('playerName'),
            roomIdInput: document.getElementById('roomId'),
            joinButton: document.getElementById('joinButton'),
            loginError: document.getElementById('loginError'),
            
            // Lobby elements
            currentRoom: document.getElementById('currentRoom'),
            playerCount: document.getElementById('playerCount'),
            playersList: document.getElementById('playersList'),
            startGameButton: document.getElementById('startGameButton'),
            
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
            faceoffSubmission: document.getElementById('faceoffSubmission'),
            faceoffVoting: document.getElementById('faceoffVoting'),
            faceoffSubmissionsList: document.getElementById('faceoffSubmissionsList'),
            
            // Winner phase
            winnerPhase: document.getElementById('winnerPhase'),
            winnerDisplay: document.getElementById('winnerDisplay'),
            newGameButton: document.getElementById('newGameButton')
        };
    }
    
    setupEventListeners() {
        this.elements.joinButton.addEventListener('click', () => this.joinGame());
        this.elements.playerNameInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.joinGame();
        });
        this.elements.roomIdInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.joinGame();
        });
        
        this.elements.startGameButton.addEventListener('click', () => this.startGame());
        
        this.elements.submitButton.addEventListener('click', () => this.submitAcro());
        this.elements.submissionInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter' && e.ctrlKey) this.submitAcro();
        });
        
        this.elements.faceoffSubmitButton.addEventListener('click', () => this.submitFaceoffAcro());
        this.elements.faceoffInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter' && e.ctrlKey) this.submitFaceoffAcro();
        });
        
        this.elements.newGameButton.addEventListener('click', () => this.resetToLobby());
    }
    
    setupSocketListeners() {
        this.socket.on('connect', () => {
            console.log('Connected to server');
        });
        
        this.socket.on('error', (message) => {
            this.showError(message);
        });
        
        this.socket.on('joinedGame', (data) => {
            this.elements.currentRoom.textContent = data.roomId;
            this.isHost = data.isHost;
            this.updateHostControls();
            this.showScreen('lobby');
        });
        
        this.socket.on('playerUpdate', (data) => {
            this.updatePlayersList(data.players);
            this.elements.playerCount.textContent = data.playerCount;
        });
        
        this.socket.on('submissionPhase', (data) => {
            this.startSubmissionPhase(data);
        });
        
        this.socket.on('votingPhase', (data) => {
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
        
        this.socket.on('gameReset', () => {
            this.resetToLobby();
        });
        
        this.socket.on('submissionReceived', () => {
            this.elements.submitButton.textContent = 'Submitted!';
            this.elements.submitButton.disabled = true;
            this.elements.submissionInput.disabled = true;
            this.hasSubmitted = true;
            document.querySelector('.submission-status').textContent = 'Submission received! Waiting for other players...';
        });
        
        this.socket.on('voteReceived', () => {
            this.hasVoted = true;
            document.querySelectorAll('.submission-option').forEach(option => {
                option.style.pointerEvents = 'none';
            });
        });
    }
    
    joinGame() {
        const playerName = this.elements.playerNameInput.value.trim();
        const roomId = this.elements.roomIdInput.value.trim() || this.generateRoomId();
        
        if (!playerName) {
            this.showError('Please enter your name');
            return;
        }
        
        this.socket.emit('joinGame', { playerName, roomId });
    }
    
    generateRoomId() {
        return Math.random().toString(36).substring(2, 8).toUpperCase();
    }
    
    startGame() {
        this.socket.emit('startGame');
    }
    
    submitAcro() {
        const submission = this.elements.submissionInput.value.trim();
        
        if (!submission) {
            alert('Please enter your acronym expansion');
            return;
        }
        
        this.socket.emit('submitAcro', submission);
    }
    
    submitFaceoffAcro() {
        const submission = this.elements.faceoffInput.value.trim();
        
        if (!submission) {
            alert('Please enter your final submission');
            return;
        }
        
        this.socket.emit('submitAcro', submission);
        this.elements.faceoffSubmitButton.textContent = 'Submitted!';
        this.elements.faceoffSubmitButton.disabled = true;
        this.elements.faceoffInput.disabled = true;
    }
    
    vote(submissionId) {
        if (this.hasVoted) return;
        
        this.socket.emit('vote', submissionId);
        
        document.querySelectorAll('.submission-option').forEach(option => {
            option.classList.remove('selected');
        });
        
        const selectedOption = document.querySelector(`[data-submission-id="${submissionId}"]`);
        if (selectedOption) {
            selectedOption.classList.add('selected');
        }
    }
    
    showScreen(screenName) {
        document.querySelectorAll('.screen').forEach(screen => {
            screen.classList.remove('active');
        });
        
        this.elements[screenName + 'Screen'].classList.add('active');
        this.currentScreen = screenName;
    }
    
    showError(message) {
        this.elements.loginError.textContent = message;
        setTimeout(() => {
            this.elements.loginError.textContent = '';
        }, 5000);
    }
    
    updateHostControls() {
        if (this.isHost) {
            this.elements.startGameButton.style.display = 'block';
            document.querySelector('.waiting-message').style.display = 'none';
        } else {
            this.elements.startGameButton.style.display = 'none';
            document.querySelector('.waiting-message').style.display = 'block';
        }
    }
    
    updatePlayersList(players) {
        this.elements.playersList.innerHTML = '';
        players.forEach(playerName => {
            const li = document.createElement('li');
            li.textContent = playerName;
            this.elements.playersList.appendChild(li);
        });
    }
    
    startSubmissionPhase(data) {
        this.showScreen('game');
        this.showPhase('submission');
        
        this.elements.roundNumber.textContent = `Round ${data.round}`;
        this.elements.gamePhase.textContent = 'Submission Phase';
        this.elements.category.textContent = data.category;
        this.elements.acronymLetters.textContent = data.acronym;
        
        this.elements.submissionInput.value = '';
        this.elements.submissionInput.disabled = false;
        this.elements.submitButton.disabled = false;
        this.elements.submitButton.textContent = 'Submit';
        this.hasSubmitted = false;
        document.querySelector('.submission-status').textContent = '';
        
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
        
        const currentPlayerName = this.elements.playerNameInput.value.trim();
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
        document.querySelectorAll('.phase').forEach(phase => {
            phase.style.display = 'none';
        });
        
        this.elements[phaseName + 'Phase'].style.display = 'block';
        this.currentPhase = phaseName;
    }
    
    updateScores(scores) {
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
        this.elements.timeRemaining.textContent = this.formatTime(timeLeft);
        
        this.timer = setInterval(() => {
            timeLeft--;
            this.elements.timeRemaining.textContent = this.formatTime(timeLeft);
            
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
        this.elements.timeRemaining.textContent = '--';
    }
    
    formatTime(seconds) {
        const mins = Math.floor(seconds / 60);
        const secs = seconds % 60;
        return `${mins}:${secs.toString().padStart(2, '0')}`;
    }
}

document.addEventListener('DOMContentLoaded', () => {
    new AcrophobiaGame();
});