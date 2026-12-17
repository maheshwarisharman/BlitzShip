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
 * Fetches all repositories accessible to a GitHub App installation across all pages
 * and deduplicates across page boundaries while preserving GitHub's order.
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

    return Array.from(byId.values())
}
