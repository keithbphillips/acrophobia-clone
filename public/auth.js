class AuthManager {
    constructor() {
        this.sessionToken = localStorage.getItem('sessionToken');
        this.user = null;
        this.init();
    }

    async init() {
        // Check if already logged in
        if (this.sessionToken) {
            const isValid = await this.validateSession();
            if (isValid) {
                window.location.href = './acromatch/';
                return;
            }
        }

        this.setupEventListeners();
    }

    setupEventListeners() {
        const loginForm = document.getElementById('loginForm');
        const registerForm = document.getElementById('registerForm');

        loginForm.addEventListener('submit', (e) => this.handleLogin(e));
        registerForm.addEventListener('submit', (e) => this.handleRegister(e));

        // Real-time validation
        const confirmPassword = document.getElementById('confirmPassword');
        const registerPassword = document.getElementById('registerPassword');
        
        confirmPassword.addEventListener('input', () => {
            if (confirmPassword.value !== registerPassword.value) {
                confirmPassword.setCustomValidity('Passwords do not match');
            } else {
                confirmPassword.setCustomValidity('');
            }
        });
    }

    async handleLogin(e) {
        e.preventDefault();
        
        const formData = new FormData(e.target);
        const loginData = {
            username: formData.get('username'),
            password: formData.get('password')
        };

        this.showLoading(true);
        this.clearError('loginError');

        try {
            const response = await fetch('./acromatch/auth/login', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(loginData)
            });

            const result = await response.json();

            if (result.success) {
                this.sessionToken = result.sessionToken;
                this.user = result.user;
                
                localStorage.setItem('sessionToken', this.sessionToken);
                localStorage.setItem('user', JSON.stringify(this.user));
                
                window.location.href = './acromatch/';
            } else {
                this.showError('loginError', result.error);
            }
        } catch (error) {
            this.showError('loginError', 'Network error. Please try again.');
            console.error('Login error:', error);
        } finally {
            this.showLoading(false);
        }
    }

    async handleRegister(e) {
        e.preventDefault();
        
        const formData = new FormData(e.target);
        const password = formData.get('password');
        const confirmPassword = document.getElementById('confirmPassword').value;

        if (password !== confirmPassword) {
            this.showError('registerError', 'Passwords do not match');
            return;
        }

        const registerData = {
            username: formData.get('username'),
            password: password,
            email: formData.get('email') || undefined
        };

        this.showLoading(true);
        this.clearError('registerError');

        try {
            const response = await fetch('./acromatch/auth/register', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(registerData)
            });

            const result = await response.json();

            if (result.success) {
                alert('Account created successfully! Please login.');
                switchToLogin();
                document.getElementById('loginUsername').value = registerData.username;
            } else {
                this.showError('registerError', result.error);
            }
        } catch (error) {
            this.showError('registerError', 'Network error. Please try again.');
            console.error('Register error:', error);
        } finally {
            this.showLoading(false);
        }
    }

    async validateSession() {
        if (!this.sessionToken) return false;

        try {
            const response = await fetch('./acromatch/api/user/profile', {
                headers: {
                    'Authorization': this.sessionToken
                }
            });

            if (response.ok) {
                const result = await response.json();
                this.user = result.user;
                return true;
            }
        } catch (error) {
            console.error('Session validation error:', error);
        }

        this.logout();
        return false;
    }

    logout() {
        localStorage.removeItem('sessionToken');
        localStorage.removeItem('user');
        this.sessionToken = null;
        this.user = null;
    }

    showError(elementId, message) {
        const errorElement = document.getElementById(elementId);
        errorElement.textContent = message;
        errorElement.style.display = 'block';
    }

    clearError(elementId) {
        const errorElement = document.getElementById(elementId);
        errorElement.textContent = '';
        errorElement.style.display = 'none';
    }

    showLoading(show) {
        const overlay = document.getElementById('loadingOverlay');
        overlay.style.display = show ? 'flex' : 'none';
    }
}

function switchToLogin() {
    document.getElementById('loginTab').classList.add('active');
    document.getElementById('registerTab').classList.remove('active');
}

function switchToRegister() {
    document.getElementById('registerTab').classList.add('active');
    document.getElementById('loginTab').classList.remove('active');
}

// Initialize auth manager when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
    new AuthManager();
});