import { loadDotEnvForDev } from './config';

/** Imported first by every entrypoint: decorators read process.env when modules load, so .env must be read before them. */
loadDotEnvForDev();
