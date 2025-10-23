/**
 * Shared utility functions used across the application
 */

import { LocalChange, LocalFileStatus, RemoteChange, RemoteChangeType } from "../fitTypes";

type Status = RemoteChangeType | LocalFileStatus;
type FileLocation = "remote" | "local";

type ComparisonResult<Env extends FileLocation> = {
    path: string;
    status: Env extends "local" ? LocalFileStatus : RemoteChangeType;
    currentSha?: string;
    extension?: string;
};

function getValueOrNull(obj: Record<string, string>, key: string): string | null {
    return obj.hasOwnProperty(key) ? obj[key] : null;
}

/**
 * Compare two SHA maps and detect changes
 * Files only in currentSha are considered added
 * Files only in storedSha are considered removed
 * Files in both with different SHAs are considered modified/changed
 */
export function compareSha<Env extends "remote" | "local">(
    currentShaMap: Record<string, string>,
    storedShaMap: Record<string, string>,
    env: Env
): ComparisonResult<Env>[] {
    const determineStatus = (
        currentSha: string | null,
        storedSha: string | null
    ): Status | null => {
        if (currentSha && storedSha && currentSha !== storedSha) {
            return env === "local" ? "changed" : "MODIFIED";
        } else if (currentSha && !storedSha) {
            return env === "local" ? "created" : "ADDED";
        } else if (!currentSha && storedSha) {
            return env === "local" ? "deleted" : "REMOVED";
        }
        return null;
    };

    return Object.keys({ ...currentShaMap, ...storedShaMap }).flatMap(
        (path): ComparisonResult<Env>[] => {
            const [currentSha, storedSha] = [
                getValueOrNull(currentShaMap, path),
                getValueOrNull(storedShaMap, path),
            ];
            const status = determineStatus(currentSha, storedSha);
            if (status) {
                return [
                    {
                        path,
                        status: status as Env extends "local"
                            ? LocalFileStatus
                            : RemoteChangeType,
                        currentSha: currentSha ?? undefined,
                        extension: extractExtension(path),
                    },
                ];
            }
            return [];
        }
    );
}

/**
 * List of recognized binary file extensions
 */
export const RECOGNIZED_BINARY_EXT = ["png", "jpg", "jpeg", "pdf"];

/**
 * Extract file extension from path
 */
export function extractExtension(path: string): string | undefined {
    return path.match(/[^.]+$/)?.[0];
}

/**
 * Determine file encoding based on extension
 */
export function getFileEncoding(path: string): "base64" | "utf-8" {
    const extension = extractExtension(path);
    const isBinary = extension && RECOGNIZED_BINARY_EXT.includes(extension);
    return isBinary ? "base64" : "utf-8";
}

/**
 * Check if two arrays contain the same elements (set equality)
 */
export function setEqual<T>(arr1: Array<T>, arr2: Array<T>): boolean {
    const set1 = new Set(arr1);
    const set2 = new Set(arr2);
    return set1.size === set2.size && [...set1].every((value) => set2.has(value));
}

/**
 * Remove line endings from base64 string
 */
export function removeLineEndingsFromBase64String(content: string): string {
    return content.replace(/\r?\n|\r|\n/g, "");
}

/**
 * Compute SHA-1 hash of content
 */
export async function computeSha1(content: string): Promise<string> {
    const enc = new TextEncoder();
    const hashBuf = await crypto.subtle.digest("SHA-1", enc.encode(content));
    const hashArray = Array.from(new Uint8Array(hashBuf));
    const hashHex = hashArray
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    return hashHex;
}

/**
 * Compute file SHA (path + content)
 */
export async function computeFileSha(path: string, content: string): Promise<string> {
    return computeSha1(path + content);
}
