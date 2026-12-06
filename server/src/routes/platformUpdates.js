'use strict';

const express = require('express');
const { getDb } = require('../database/db');
const { authenticateToken, requireTenant } = require('../middleware/auth');

const router = express.Router();
router.use(authenticateToken, requireTenant);

router.get('/latest', (req, res, next) => {
  try {
    const latest = getDb().prepare(`SELECT id, title, version, body, published_at
      FROM platform_updates WHERE is_published = 1 ORDER BY published_at DESC, id DESC LIMIT 1`).get();
    res.json({ success: true, data: latest || null });
  } catch (err) { next(err); }
});

module.exports = router;
