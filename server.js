const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const cors = require('cors');

const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

app.use(cors());
app.use(express.json());

app.get('/', (req, res) => {
  res.send('WebRTC Signaling Server Running');
});

// Store active sessions
// Key: sessionToken, Value: { studioSlug, callerId, calleeId, socket }
const sessions = new Map();

// Store user socket connections
// Key: socket.id, Value: { sessionToken, studioSlug, role }
const userSockets = new Map();

io.on('connection', (socket) => {
  console.log('User connected:', socket.id);

  // CALLER: Join/Start a call session
  socket.on('join-session', (data) => {
    const { sessionToken, studioSlug, role } = data;
    
    console.log(`${role} joining session:`, sessionToken);

    // Store user socket info
    userSockets.set(socket.id, {
      sessionToken,
      studioSlug,
      role,
      joinedAt: new Date()
    });

    // Check if session already exists
    if (sessions.has(sessionToken)) {
      // Session exists - this is the CALLEE joining
      const session = sessions.get(sessionToken);
      session.calleeId = socket.id;
      session.calleeSocket = socket;
      
      console.log('Callee joined session:', sessionToken);
      console.log('Session participants - Caller:', session.callerId, 'Callee:', session.calleeId);
      
      // Notify caller that callee joined
      if (session.callerSocket) {
        session.callerSocket.emit('callee-joined', {
          calleeId: socket.id,
          sessionToken
        });
      }
    } else {
      // Create new session - this is the CALLER
      const newSession = {
        sessionToken,
        studioSlug,
        callerId: socket.id,
        calleeId: null,
        callerSocket: socket,
        calleeSocket: null,
        createdAt: new Date()
      };
      
      sessions.set(sessionToken, newSession);
      console.log('New session created:', sessionToken);
    }

    // Join socket to a room based on sessionToken
    socket.join(sessionToken);
  });

  // SIGNALING: Handle WebRTC Offer
  socket.on('offer', (data) => {
    const { sessionToken, offer } = data;
    
    console.log(`Offer from ${socket.id} in session ${sessionToken}`);

    const session = sessions.get(sessionToken);
    if (!session) {
      console.error('Session not found:', sessionToken);
      return;
    }

    // Send offer to the other peer
    if (session.callerId === socket.id && session.calleeSocket) {
      // Caller sending offer to callee
      session.calleeSocket.emit('offer', {
        offer,
        from: socket.id,
        sessionToken
      });
    } else if (session.calleeId === socket.id && session.callerSocket) {
      // Callee sending offer to caller
      session.callerSocket.emit('offer', {
        offer,
        from: socket.id,
        sessionToken
      });
    }
  });

  // SIGNALING: Handle WebRTC Answer
  socket.on('answer', (data) => {
    const { sessionToken, answer } = data;
    
    console.log(`Answer from ${socket.id} in session ${sessionToken}`);

    const session = sessions.get(sessionToken);
    if (!session) {
      console.error('Session not found:', sessionToken);
      return;
    }

    // Send answer to the other peer
    if (session.callerId === socket.id && session.calleeSocket) {
      // Caller sending answer to callee
      session.calleeSocket.emit('answer', {
        answer,
        from: socket.id,
        sessionToken
      });
    } else if (session.calleeId === socket.id && session.callerSocket) {
      // Callee sending answer to caller
      session.callerSocket.emit('answer', {
        answer,
        from: socket.id,
        sessionToken
      });
    }
  });

  // SIGNALING: Handle ICE Candidates
  socket.on('ice-candidate', (data) => {
    const { sessionToken, candidate } = data;

    const session = sessions.get(sessionToken);
    if (!session) {
      console.error('Session not found:', sessionToken);
      return;
    }

    // Send ICE candidate to the other peer
    if (session.callerId === socket.id && session.calleeSocket) {
      // Caller sending ICE candidate to callee
      session.calleeSocket.emit('ice-candidate', {
        candidate,
        from: socket.id,
        sessionToken
      });
    } else if (session.calleeId === socket.id && session.callerSocket) {
      // Callee sending ICE candidate to caller
      session.callerSocket.emit('ice-candidate', {
        candidate,
        from: socket.id,
        sessionToken
      });
    }
  });

  // Handle disconnect
  socket.on('disconnect', () => {
    console.log('User disconnected:', socket.id);

    const userInfo = userSockets.get(socket.id);
    if (userInfo) {
      const { sessionToken } = userInfo;
      const session = sessions.get(sessionToken);

      if (session) {
        // Notify the other peer
        if (session.callerId === socket.id && session.calleeSocket) {
          session.calleeSocket.emit('caller-disconnected', {
            sessionToken
          });
          session.calleeSocket.leave(sessionToken);
        } else if (session.calleeId === socket.id && session.callerSocket) {
          session.callerSocket.emit('callee-disconnected', {
            sessionToken
          });
          session.callerSocket.leave(sessionToken);
        }

        // Delete session if both peers are gone
        sessions.delete(sessionToken);
        console.log('Session deleted:', sessionToken);
      }

      userSockets.delete(socket.id);
    }
  });

  // Handle error
  socket.on('error', (error) => {
    console.error('Socket error:', error);
  });
});

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    activeSessions: sessions.size,
    connectedUsers: userSockets.size,
    timestamp: new Date()
  });
});

// Debug endpoint
app.get('/debug/sessions', (req, res) => {
  const sessionList = Array.from(sessions.entries()).map(([token, session]) => ({
    sessionToken: token,
    studioSlug: session.studioSlug,
    callerId: session.callerId,
    calleeId: session.calleeId || 'waiting',
    createdAt: session.createdAt,
    duration: Math.round((new Date() - session.createdAt) / 1000) + 's'
  }));

  res.json({
    activeSessions: sessions.size,
    connectedUsers: userSockets.size,
    sessions: sessionList
  });
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`🚀 Signaling server running on port ${PORT}`);
  console.log(`📡 WebSocket ready for connections`);
  console.log(`🏥 Health check: http://localhost:${PORT}/health`);
});