import path from "path";

const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;
const SAFE_FILE = /^[A-Za-z0-9_-]{1,120}\.png$/;

export function isSafeQrId(value: string): boolean {
  return SAFE_ID.test(value);
}

export function isSafeQrFileName(value: string): boolean {
  return SAFE_FILE.test(value) && path.basename(value) === value;
}
