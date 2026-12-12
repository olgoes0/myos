'use strict';

const SUPPORTED_TOKEN_PLATFORMS = new Set(['android', 'web']);

function isSupportedPushToken(value) {
  return !!value && typeof value === 'object' && SUPPORTED_TOKEN_PLATFORMS.has(value.platform) &&
    typeof value.token === 'string' && value.token.trim().length > 0;
}

module.exports = { isSupportedPushToken };
