module.exports = {
  apps: [
    {
      name: 'cyclepro-vps-server',
      script: 'src/server.js',
      cwd: '/srv/cyclepro/development',
      instances: 1,
      autorestart: true,
      max_memory_restart: '300M',
      env: {
        NODE_ENV: 'production',
      },
    },
  ],
};
