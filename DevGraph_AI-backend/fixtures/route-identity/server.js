const express = require('express');
const app = express();
function flat() {}
function nested() {}
app.get('/foo-bar', flat);
app.get('/foo/bar', nested);
