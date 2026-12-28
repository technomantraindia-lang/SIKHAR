import fs from 'fs';
import app, { initializeData } from './server/app.js';

// Start Server on UNIX socket (SOCKET_PATH) or 0.0.0.0:PORT
const SOCKET_PATH = process.env.SOCKET_PATH;
const PORT = process.env.PORT || 5000;

function onListening() {
  if (SOCKET_PATH) {
    try {
      fs.chmodSync(SOCKET_PATH, '0777');
    } catch (err) {
      console.warn('Could not open the socket to the web server user:', err.message);
    }
  }
  console.log(`=======================================================`);
  console.log(`🚀 SIKHAR FLEET NODE.JS APP RUNNING ON ${SOCKET_PATH ? `UNIX SOCKET: ${SOCKET_PATH}` : `PORT ${PORT}`}`);
  console.log(`=======================================================`);
  initializeData();
}

if (SOCKET_PATH && fs.existsSync(SOCKET_PATH)) {
  try {
    fs.unlinkSync(SOCKET_PATH);
  } catch (err) {
    console.warn('Could not remove the old socket file:', err.message);
  }
}

const server = SOCKET_PATH ? app.listen(SOCKET_PATH, onListening) : app.listen(PORT, '0.0.0.0', onListening);

server.on('error', (err) => {
  console.error('🔥 SERVER LISTEN ERROR:', err);
});

export default app;
