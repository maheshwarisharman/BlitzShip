import { describe, expect, test } from "bun:test";
import {
    fetchAllInstallationRepos,
    type GitHubInstallationRepo,
} from "./githubRepos.js";

function makeRepo(id: number, updatedAt?: string): GitHubInstallationRepo {
    return {
        id,
        name: `repo-${id}`,
        ...(updatedAt ? { updated_at: updatedAt } : {}),
    };
}

describe("fetchAllInstallationRepos", () => {
    test("fetches all pages using Link header and preserves page order", async () => {
        const calls: Array<{ page: number; perPage: number }> = [];

        const repos = await fetchAllInstallationRepos(async (page, perPage) => {
            calls.push({ page, perPage });
            if (page === 1) {
                return {
                    totalCount: 5,
                    linkHeader: '<https://api.github.com/installation/repositories?per_page=2&page=2>; rel="next"',
                    repositories: [makeRepo(1), makeRepo(2)],
                };
            }
            if (page === 2) {
                return {
                    totalCount: 5,
                    linkHeader: '<https://api.github.com/installation/repositories?per_page=2&page=3>; rel="next", <https://api.github.com/installation/repositories?per_page=2&page=1>; rel="prev"',
                    repositories: [makeRepo(3), makeRepo(4)],
                };
            }
            return {
                totalCount: 5,
                linkHeader: '<https://api.github.com/installation/repositories?per_page=2&page=2>; rel="prev"',
                repositories: [makeRepo(5)],
            };
        }, 2);

        expect(calls).toEqual([
            { page: 1, perPage: 2 },
            { page: 2, perPage: 2 },
            { page: 3, perPage: 2 },
        ]);
        expect(repos.map((r) => r.id)).toEqual([1, 2, 3, 4, 5]);
    });

    test("stops cleanly on a single full page when totalCount matches and Link header is absent", async () => {
        const calls: number[] = [];

        const repos = await fetchAllInstallationRepos(async (page) => {
            calls.push(page);
            return {
                totalCount: 2,
                repositories: [makeRepo(10), makeRepo(20)],
            };
        }, 2);

        expect(calls).toEqual([1]);
        expect(repos.map((r) => r.id)).toEqual([10, 20]);
    });

    test("falls back to page size and totalCount when Link header is absent across multiple pages", async () => {
        const calls: number[] = [];

        const repos = await fetchAllInstallationRepos(async (page) => {
            calls.push(page);
            if (page === 1) {
                return {
                    totalCount: 3,
                    repositories: [makeRepo(1), makeRepo(2)],
                };
            }
            return {
                totalCount: 3,
                repositories: [makeRepo(3)],
            };
        }, 2);

        expect(calls).toEqual([1, 2]);
        expect(repos.map((r) => r.id)).toEqual([1, 2, 3]);
    });

    test("deduplicates repositories shifted across page boundaries", async () => {
        const repos = await fetchAllInstallationRepos(async (page) => {
            if (page === 1) {
                return {
                    linkHeader: '<https://api.github.com/installation/repositories?page=2>; rel="next"',
                    repositories: [
                        makeRepo(1, "2025-01-01T00:00:00Z"),
                        makeRepo(2, "2025-01-02T00:00:00Z"),
                    ],
                };
            }
            return {
                repositories: [
                    makeRepo(2, "2025-01-05T00:00:00Z"),
                    makeRepo(3, "2025-01-03T00:00:00Z"),
                ],
            };
        }, 2);

        expect(repos.map((r) => r.id)).toEqual([1, 2, 3]);
        expect(repos[1]?.updated_at).toBe("2025-01-05T00:00:00Z");
    });

    test("returns empty array when installation has no repositories", async () => {
        const repos = await fetchAllInstallationRepos(async () => ({
            totalCount: 0,
            repositories: [],
        }));

        expect(repos).toEqual([]);
    });
});
