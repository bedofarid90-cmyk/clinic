'use strict';

const path = require('path');

const SERVER_ROOT = path.resolve(__dirname, '..', '..');

function resolveUploadPaths() {
  if (!process.env.UPLOAD_PATH) {
    return {
      uploadsBaseDir: path.join(SERVER_ROOT, 'uploads'),
      ultrasoundDir: path.join(SERVER_ROOT, 'uploads', 'ultrasounds'),
      templatesDir: path.join(SERVER_ROOT, 'uploads', 'clinic-templates'),
    };
  }

  const configured = path.resolve(process.env.UPLOAD_PATH);
  // Backward compatibility for deployments that pointed UPLOAD_PATH at .../ultrasounds
  if (path.basename(configured).toLowerCase() === 'ultrasounds') {
    const baseDir = path.dirname(configured);
    return {
      uploadsBaseDir: baseDir,
      ultrasoundDir: configured,
      templatesDir: path.join(baseDir, 'clinic-templates'),
    };
  }

  return {
    uploadsBaseDir: configured,
    ultrasoundDir: path.join(configured, 'ultrasounds'),
    templatesDir: path.join(configured, 'clinic-templates'),
  };
}

function resolveSafePath(rootDir, relativePath) {
  const root = path.resolve(rootDir);
  const resolved = path.resolve(root, String(relativePath || ''));
  return resolved.startsWith(`${root}${path.sep}`) ? resolved : null;
}

module.exports = { resolveUploadPaths, resolveSafePath };
