import nextEnv from '@next/env';
import { resolve } from 'node:path';

const { loadEnvConfig } = nextEnv;

// In development the repo-root .env is the single source of configuration (real deployments set variables directly).
if (process.env.NODE_ENV !== 'production') loadEnvConfig(resolve(process.cwd(), '../..'));

/** @type {import('next').NextConfig} */
export default {
  transpilePackages: ['@niansmail/shared'],
  poweredByHeader: false,
};
