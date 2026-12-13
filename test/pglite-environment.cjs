const { TestEnvironment } = require('jest-environment-node');
const { PGlite } = require('@electric-sql/pglite');

// Load the WASM engine outside Jest's VM so its native dynamic imports work
// without requiring experimental VM flags for the entire test suite.
module.exports = class extends TestEnvironment {
  async setup() {
    await super.setup();
    this.global.PGliteTest = PGlite;
  }
};
