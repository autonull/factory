import { type FactoryConfig, loadConfig } from '../../../packages/core/src/config.js';

export const config: FactoryConfig = loadConfig();
export const PORT = config.port;
export const HOST = config.host;
export const MODEL = config.model;