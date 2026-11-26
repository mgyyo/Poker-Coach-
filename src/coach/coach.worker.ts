/// <reference lib="webworker" />
import { type CoachRequest, analyze } from './analyze';

const ctx = self as unknown as DedicatedWorkerGlobalScope;
ctx.onmessage = (e: MessageEvent<CoachRequest>) => {
  ctx.postMessage(analyze(e.data));
};
