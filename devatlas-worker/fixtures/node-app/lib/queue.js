const { v4: uuidv4 } = require('uuid');

/** Places a job onto the in-memory queue. */
function enqueue(job) {
  const id = uuidv4();
  return { id, job };
}

const drain = async (queue) => {
  for (const item of queue) {
    await handle(item);
  }
};

function handle(item) {
  if (!item) return null;
  return item;
}

class Worker {
  constructor(name) { this.name = name; }
  start() { return drain([]); }
}

module.exports = { enqueue, drain, Worker };
