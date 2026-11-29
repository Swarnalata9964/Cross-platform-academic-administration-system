/**
 * PM2 Process Manager Configuration
 * Cross-Platform Academic Administration System — Production Backend
 *
 * Usage:
 *   pm2 start ecosystem.config.js --env production
 *   pm2 status
 *   pm2 logs academic-admin-backend
 *   pm2 reload ecosystem.config.js --env production
 *   pm2 stop academic-admin-backend
 *   pm2 delete academic-admin-backend
 */

module.exports = {
  apps: [
    {
      name: "academic-admin-backend",
      script: "./server.js",
      cwd: __dirname,
      instances: "max", // Scale across all available CPU cores (cluster mode)
      exec_mode: "cluster",
      autorestart: true,
      watch: false,
      max_memory_restart: "512M",
      env: {
        NODE_ENV: "development",
        PORT: 5000
      },
      env_production: {
        NODE_ENV: "production",
        PORT: 5000
      },
      log_date_format: "YYYY-MM-DD HH:mm:ss Z",
      error_file: "./logs/pm2-error.log",
      out_file: "./logs/pm2-out.log",
      merge_logs: true,
      kill_timeout: 5000, // Graceful shutdown window before SIGKILL
      listen_timeout: 8000
    }
  ]
};

