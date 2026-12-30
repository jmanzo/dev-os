export const maxBodyBytes = 32 * 1024 * 1024;
export const maxDrainBytes = 32 * 1024 * 1024;
export const requestTimeoutMs = 30_000;
export const headersTimeoutMs = 10_000;
export const keepAliveTimeoutMs = 5_000;
export const shutdownGraceMs = 5_000;

export type Limits = {
  maxBodyBytes: number;
  maxDrainBytes: number;
  requestTimeoutMs: number;
  headersTimeoutMs: number;
  keepAliveTimeoutMs: number;
  shutdownGraceMs: number;
};

export const limits: Limits = {
  maxBodyBytes,
  maxDrainBytes,
  requestTimeoutMs,
  headersTimeoutMs,
  keepAliveTimeoutMs,
  shutdownGraceMs,
};
