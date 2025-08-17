# Acrophobia Clone

A faithful recreation of the classic 90s multiplayer word game Acrophobia, built with Node.js, Express, and Socket.IO.

## About Acrophobia

Acrophobia is a creative word game where players compete to create the funniest, most creative, or most relevant acronym expansions. Players are given a random acronym (3-7 letters) and a category, then must create a phrase where each word starts with the successive letters of the acronym.

## Game Features

- **Authentic 90s Experience**: Faithful recreation of the original game mechanics
- **Real-time Multiplayer**: Up to 11 players per room
- **Room System**: Create or join custom game rooms
- **Multiple Game Phases**:
  - Submission Phase (90-120 seconds depending on acronym length)
  - Voting Phase (30 seconds)
  - Results Display
  - Final Faceoff between top 2 players
- **Scoring System**: Points awarded based on votes received
- **24 Categories**: Sports, Food & Drink, Movies & TV, Music, Technology, and more
- **Mobile Responsive**: Works on desktop and mobile devices

## How to Play

1. **Join a Game**: Enter your name and optionally a room ID (or let the system generate one)
2. **Wait for Players**: Need at least 2 players to start
3. **Submission Phase**: 
   - You'll see an acronym (e.g., "CIC") and category (e.g., "Food & Drink")
   - Create a phrase using those letters: "Chocolate Ice Cream"
   - Submit within the time limit (90s for 3-5 letters, 120s for 6-7 letters)
4. **Voting Phase**: 
   - All submissions are shown anonymously
   - Vote for your favorite (you can't vote for your own)
   - 30 seconds to vote
5. **Results**: See who won the round and current scores
6. **Win Condition**: First player to reach 30 points triggers a faceoff
7. **Faceoff**: Top 2 players compete in a final round for the victory

## Installation & Setup

### Prerequisites
- Node.js (v14 or higher)
- npm

### Installation
```bash
# Clone or download the project
cd acrophobia

# Install dependencies
npm install

# Start the server
npm start
```

### Development
```bash
# For development with auto-restart
npm run dev
```

## Usage

1. Start the server: `npm start`
2. Open your browser to `http://localhost:3000`
3. Enter your name and join a room
4. Share the room ID with friends to play together
5. Have fun creating hilarious acronyms!

## Game Rules

- **Acronym Creation**: Each word in your phrase must start with the corresponding letter
- **Category Relevance**: Try to make your acronym relevant to the given category
- **Creativity Counts**: Funny, clever, or unexpected phrases often win votes
- **No Self-Voting**: You cannot vote for your own submission
- **Time Limits**: Submit quickly for bonus consideration
- **Fair Play**: All submissions are anonymous during voting

## Technical Details

- **Backend**: Node.js with Express and Socket.IO
- **Frontend**: Vanilla HTML, CSS, and JavaScript
- **Real-time Communication**: WebSocket connections for instant updates
- **Game State Management**: Server-side game logic with client synchronization
- **Responsive Design**: Works on desktop and mobile browsers

## Original Game History

Acrophobia was originally created by Andrea Shubert and programmed by Kenrick Mock and Michelle Hoyle in 1995. It started as an IRC bot game in 1994 and became a popular online game in the late 90s. The game won GameSpot's 1997 "Best Online-Only Game" award.

## License

MIT License - Feel free to modify and distribute as needed.

## Contributing

This is a faithful recreation of the original Acrophobia game. Bug fixes and improvements to maintain authenticity are welcome!