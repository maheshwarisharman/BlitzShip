import axios from 'axios'

const GITHUB_REPOS_PER_PAGE = 100
const MAX_REPO_PAGES = 100

export interface GitHubInstallationRepo {
    id: number
    updated_at?: string | null
    pushed_at?: string | null
    created_at?: string | null
    [key: string]: unknown
}

interface InstallationRepositoriesResponse {
    total_count?: number
    repositories?: GitHubInstallationRepo[]
}

export type FetchInstallationReposPage = (
    page: number,
    perPage: number
) => Promise<{
    repositories: GitHubInstallationRepo[]
    totalCount?: number
    linkHeader?: string
}>

function hasNextPageLink(linkHeader: unknown): boolean | null {
    if (typeof linkHeader !== 'string' || !linkHeader.trim()) return null
    return /;\s*rel=["']?next["']?/i.test(linkHeader)
}

function parseTimestamp(value: string | null | undefined): number {
    if (!value) return 0
    const ms = Date.parse(value)
    return Number.isNaN(ms) ? 0 : ms
}

function getRepoLatestActivityMs(repo: GitHubInstallationRepo): number {
    return Math.max(
        parseTimestamp(repo.pushed_at),
        parseTimestamp(repo.updated_at),
        parseTimestamp(repo.created_at)
    )
}

/**
 * Creates a page fetcher backed by GitHub's GET /installation/repositories endpoint.
 */
export function createGitHubRepoPageFetcher(accessToken: string): FetchInstallationReposPage {
    return async (page: number, perPage: number) => {
        const response = await axios.get<InstallationRepositoriesResponse>(
            'https://api.github.com/installation/repositories',
            {
                headers: {
                    Authorization: `Bearer ${accessToken}`,
                    Accept: 'application/vnd.github.v3+json'
                },
                params: {
                    per_page: perPage,
                    page
                }
            }
        )

        const linkHeader = typeof response.headers?.link === 'string'
            ? response.headers.link
            : undefined

        return {
            repositories: response.data.repositories ?? [],
            totalCount: response.data.total_count,
            linkHeader
        }
    }
}

/**
 * Fetches all repositories accessible to a GitHub App installation across all pages,
 * deduplicates across page boundaries, and sorts them newest-activity-first.
 */
export async function fetchAllInstallationRepos(
    fetchPage: FetchInstallationReposPage,
    perPage: number = GITHUB_REPOS_PER_PAGE
): Promise<GitHubInstallationRepo[]> {
    const byId = new Map<number, GitHubInstallationRepo>()

    for (let page = 1; page <= MAX_REPO_PAGES; page++) {
        const { repositories, totalCount, linkHeader } = await fetchPage(page, perPage)

        for (const repo of repositories) {
            byId.set(repo.id, repo)
        }

        if (repositories.length === 0) break

        const nextFromLink = hasNextPageLink(linkHeader)
        if (nextFromLink === false) break
        if (nextFromLink === null) {
            if (typeof totalCount === 'number' && byId.size >= totalCount) break
            if (repositories.length < perPage) break
        }
    }

    return Array.from(byId.values()).sort((a, b) => {
        const timeDiff = getRepoLatestActivityMs(b) - getRepoLatestActivityMs(a)
        if (timeDiff !== 0) return timeDiff
        return b.id - a.id
    })
}
