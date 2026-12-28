import app, { initializeData } from './app.js';

const PORT = process.env.PORT || 5000;

// Start Server on 0.0.0.0
const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`=======================================================`);
  console.log(`🚀 SIKHAR FLEET NODE.JS BACKEND RUNNING ON PORT ${PORT}`);
  console.log(`=======================================================`);
  initializeData();
});

server.on('error', (err) => {
  console.error('🔥 SERVER LISTEN ERROR:', err);
});

export default app;
