import { oxogConfig } from './eslint.base.mjs';

// Browser globals: the browser plugin and the localStorage/http transports run in browsers too
export default oxogConfig({ browser: true });
