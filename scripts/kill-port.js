const { execSync } = require('child_process');

const port = process.argv[2] || process.env.PORT || 5000;

function killOnWindows() {
  try {
    const output = execSync(`netstat -ano | findstr :${port}`, { encoding: 'utf8' });
    const pids = new Set();

    for (const line of output.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed.includes('LISTENING')) continue;
      const parts = trimmed.split(/\s+/);
      const pid = parts[parts.length - 1];
      if (pid && pid !== '0') pids.add(pid);
    }

    for (const pid of pids) {
      try {
        execSync(`taskkill /PID ${pid} /F`, { stdio: 'ignore' });
        console.log(`Freed port ${port} (stopped PID ${pid})`);
      } catch {
        // process may have already exited
      }
    }
  } catch {
    // port already free
  }
}

function killOnUnix() {
  try {
    execSync(`lsof -ti:${port} | xargs kill -9 2>/dev/null`, { stdio: 'ignore', shell: true });
    console.log(`Freed port ${port}`);
  } catch {
    // port already free
  }
}

if (process.platform === 'win32') {
  killOnWindows();
} else {
  killOnUnix();
}
