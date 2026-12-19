'use strict';

const { analyze, fixSource } = require('../src/engine');

const find = (src, file = 'a.js') => analyze(src, file);
const rules = (src, file = 'a.js') => find(src, file).map((f) => f.rule);
const fix = (src, file = 'a.js') => fixSource(src, file);

module.exports = { find, rules, fix };
