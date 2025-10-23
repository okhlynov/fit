/**
 * Obsidian Vault implementation of ILocalRepository
 * Handles file operations within an Obsidian vault
 */

import { TFile, Vault, arrayBufferToBase64, base64ToArrayBuffer } from "obsidian";
import {
    ILocalRepository,
    LocalFile,
    LocalFileOperation,
} from "../../domain/repositories/ILocalRepository";
import { FileChange } from "../../domain/models/FileChange";
import {
    computeFileSha,
    RECOGNIZED_BINARY_EXT,
    extractExtension,
    compareSha,
} from "../../shared/utils";

export class ObsidianVaultRepository implements ILocalRepository {
    private vault: Vault;
    private excludePatterns: string[];

    constructor(vault: Vault, excludePatterns: string[] = ["_fit/"]) {
        this.vault = vault;
        this.excludePatterns = excludePatterns;
    }

    async readFile(path: string): Promise<LocalFile> {
        const file = await this.getTFile(path);
        const extension = extractExtension(path);
        const isBinary = extension && RECOGNIZED_BINARY_EXT.includes(extension);

        let content: string;
        let encoding: "base64" | "utf-8";

        if (isBinary) {
            const arrayBuffer = await this.vault.readBinary(file);
            content = arrayBufferToBase64(arrayBuffer);
            encoding = "base64";
        } else {
            content = await this.vault.read(file);
            encoding = "utf-8";
        }

        const sha = await computeFileSha(path, content);

        return {
            path,
            content,
            encoding,
            sha,
            exists: true,
        };
    }

    async writeFile(
        path: string,
        content: string,
        encoding: "base64" | "utf-8"
    ): Promise<LocalFileOperation> {
        try {
            const file = this.vault.getAbstractFileByPath(path);

            // Ensure parent directory exists
            await this.ensureDirectoryExists(path);

            if (file && file instanceof TFile) {
                // File exists - modify it
                await this.vault.modifyBinary(file, base64ToArrayBuffer(content));
                return {
                    path,
                    operation: "modified",
                    success: true,
                };
            } else if (!file) {
                // File doesn't exist - create it
                await this.vault.createBinary(path, base64ToArrayBuffer(content));
                return {
                    path,
                    operation: "created",
                    success: true,
                };
            } else {
                throw new Error(
                    `Path ${path} exists but is not a file (type: ${typeof file})`
                );
            }
        } catch (error: any) {
            return {
                path,
                operation: "created",
                success: false,
                error: error.message,
            };
        }
    }

    async deleteFile(path: string): Promise<LocalFileOperation> {
        try {
            const file = this.vault.getAbstractFileByPath(path);
            if (file && file instanceof TFile) {
                await this.vault.delete(file);
                return {
                    path,
                    operation: "deleted",
                    success: true,
                };
            }
            throw new Error(
                `File ${path} not found or is not a file (type: ${typeof file})`
            );
        } catch (error: any) {
            return {
                path,
                operation: "deleted",
                success: false,
                error: error.message,
            };
        }
    }

    async fileExists(path: string): Promise<boolean> {
        const file = this.vault.getAbstractFileByPath(path);
        return file instanceof TFile;
    }

    async listFiles(excludePatterns?: string[]): Promise<string[]> {
        const patterns = excludePatterns || this.excludePatterns;
        const allFiles = this.vault.getFiles();

        return allFiles
            .map((f) => f.path)
            .filter((path) => {
                // Exclude files matching any exclude pattern
                return !patterns.some((pattern) => path.startsWith(pattern));
            });
    }

    async computeFileSha(path: string): Promise<string> {
        const file = await this.readFile(path);
        return file.sha;
    }

    async computeAllFileShas(
        excludePatterns?: string[]
    ): Promise<Record<string, string>> {
        const paths = await this.listFiles(excludePatterns);
        const shaPromises = paths.map(async (path): Promise<[string, string]> => {
            const sha = await this.computeFileSha(path);
            return [path, sha];
        });

        const shaEntries = await Promise.all(shaPromises);
        return Object.fromEntries(shaEntries);
    }

    detectLocalChanges(
        currentState: Record<string, string>,
        previousState: Record<string, string>
    ): FileChange[] {
        const changes = compareSha(currentState, previousState, "local");

        return changes.map(
            (change) =>
                new FileChange({
                    path: change.path,
                    status: this.mapLocalStatus(change.status),
                    origin: "local",
                    sha: change.currentSha,
                    extension: change.extension,
                })
        );
    }

    async batchUpdate(
        filesToWrite: Array<{
            path: string;
            content: string;
            encoding: "base64" | "utf-8";
        }>,
        filesToDelete: string[]
    ): Promise<LocalFileOperation[]> {
        const writeOperations = filesToWrite.map(({ path, content, encoding }) =>
            this.writeFile(path, content, encoding)
        );

        const deleteOperations = filesToDelete.map((path) =>
            this.deleteFile(path)
        );

        const results = await Promise.all([...writeOperations, ...deleteOperations]);
        return results;
    }

    async createBackup(path: string, backupDir: string = "_fit"): Promise<void> {
        const file = await this.getTFile(path);
        const backupPath = `${backupDir}/${path}`;

        // Ensure backup directory exists
        await this.ensureDirectoryExists(backupPath);

        // Read original file
        const binary = await this.vault.readBinary(file);

        // Check if backup already exists
        const backupFile = this.vault.getAbstractFileByPath(backupPath);
        if (backupFile && backupFile instanceof TFile) {
            await this.vault.modifyBinary(backupFile, binary);
        } else {
            await this.vault.createBinary(backupPath, binary);
        }
    }

    async ensureDirectoryExists(filePath: string): Promise<void> {
        // Extract folder path (exclude the last /)
        const folderPath = filePath.match(/^(.*)\//)?.[1] || "";
        if (folderPath !== "") {
            const folder = this.vault.getAbstractFileByPath(folderPath);
            if (!folder) {
                await this.vault.createFolder(folderPath);
            }
        }
    }

    private async getTFile(path: string): Promise<TFile> {
        const file = this.vault.getAbstractFileByPath(path);
        if (file && file instanceof TFile) {
            return file;
        }
        throw new Error(
            `File ${path} not found or is not a TFile (type: ${typeof file})`
        );
    }

    private mapLocalStatus(
        status: "created" | "changed" | "deleted"
    ): "created" | "modified" | "deleted" {
        return status === "changed" ? "modified" : status;
    }
}
