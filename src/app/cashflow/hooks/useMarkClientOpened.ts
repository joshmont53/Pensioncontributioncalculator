import { useEffect } from 'react';
import { useRepository } from '../data/RepositoryProvider';

/**
 * Records that the adviser opened this client (FAT-152), once per client per
 * visit to a page. A failure is ignored: it only affects "Last opened", and
 * shouldn't stop the page from working.
 */
export function useMarkClientOpened(clientId: string | null | undefined) {
  const repo = useRepository();
  useEffect(() => {
    if (!clientId) return;
    repo.clientOpens.markOpened(clientId).catch(() => {});
  }, [repo, clientId]);
}
