/**
 * Local Repository Adapter
 *
 * Wraps ILocalRepository to implement the unified IRepository interface.
 * Most operations map directly since local operations are already at the right level.
 */

import {
    IRepository,
    RepositoryFile,
    FileOperationResult,
    RepositoryInfo,
    RepositoryState,
} from "../../domain/repositories/IRepository";
import {
    ILocalRepository,
    LocalFile,
    LocalFileOperation,
} from "../../domain/repositories/ILocalRepository";
import { FileChange } from "../../domain/models/FileChange";

export class LocalRepositoryAdapter implements IRepository {
    private localRepo: ILocalRepository;
    private name: string;
    private location: string;

    constructor(localRepo: ILocalRepository, name: string, location: string) {
        this.localRepo = localRepo;
        this.name = name;
        this.location = location;
    }

    async getInfo(): Promise<RepositoryInfo> {
        return {
            type: "local",
            name: this.name,
            location: this.location,
        };
    }

    async readFile(path: string): Promise<RepositoryFile> {
        const localFile = await this.localRepo.readFile(path);
        return this.mapLocalFileToRepositoryFile(localFile);
    }

    async writeFile(
        path: string,
        content: string,
        encoding: "base64" | "utf-8"
    ): Promise<FileOperationResult> {
        const result = await this.localRepo.writeFile(path, content, encoding);
        return this.mapLocalOperationToFileOperation(result);
    }

    async deleteFile(path: string): Promise<FileOperationResult> {
        const result = await this.localRepo.deleteFile(path);
        return this.mapLocalOperationToFileOperation(result);
    }

    async fileExists(path: string): Promise<boolean> {
        return this.localRepo.fileExists(path);
    }

    async listFiles(excludePatterns?: string[]): Promise<string[]> {
        return this.localRepo.listFiles(excludePatterns);
    }

    async computeFileHash(path: string): Promise<string> {
        return this.localRepo.computeFileSha(path);
    }

    async computeAllFileHashes(
        excludePatterns?: string[]
    ): Promise<Record<string, string>> {
        return this.localRepo.computeAllFileShas(excludePatterns);
    }

    async batchUpdate(
        filesToWrite: Array<{
            path: string;
            content: string;
            encoding: "base64" | "utf-8";
        }>,
        filesToDelete: string[]
    ): Promise<FileOperationResult[]> {
        const results = await this.localRepo.batchUpdate(
            filesToWrite,
            filesToDelete
        );
        return results.map((r) => this.mapLocalOperationToFileOperation(r));
    }

    detectChanges(
        currentState: Record<string, string>,
        previousState: Record<string, string>
    ): FileChange[] {
        return this.localRepo.detectLocalChanges(currentState, previousState);
    }

    async getState(excludePatterns?: string[]): Promise<RepositoryState> {
        const fileHashes = await this.localRepo.computeAllFileShas(
            excludePatterns
        );
        return {
            fileHashes,
            version: new Date().toISOString(), // Use timestamp as version for local repos
        };
    }

    async commit(message: string): Promise<string> {
        // Local repositories don't have commits
        // Return timestamp as a pseudo-version
        return new Date().toISOString();
    }

    async createBackup(path: string, backupDir: string): Promise<void> {
        return this.localRepo.createBackup(path, backupDir);
    }

    async ensureDirectoryExists(path: string): Promise<void> {
        return this.localRepo.ensureDirectoryExists(path);
    }

    // Helper methods to map between types

    private mapLocalFileToRepositoryFile(localFile: LocalFile): RepositoryFile {
        return {
            path: localFile.path,
            content: localFile.content,
            encoding: localFile.encoding,
            hash: localFile.sha,
            exists: localFile.exists,
        };
    }

    private mapLocalOperationToFileOperation(
        localOp: LocalFileOperation
    ): FileOperationResult {
        return {
            path: localOp.path,
            operation: localOp.operation,
            success: localOp.success,
            error: localOp.error,
        };
    }
}
