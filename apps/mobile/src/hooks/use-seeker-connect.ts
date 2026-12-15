import { SeekerConnect } from '@solana-mobile/seeker-connect-react-native'
import { useQuery } from '@tanstack/react-query'
import { setUpSeekerConnect } from '@/services/seeker-connect'

/**
 * Whether this phone's wallet is a certified Seeker wallet. Configures Seeker Connect once per
 * launch; the answer does not change while the app runs. Android only.
 */
export function useSeekerConnect() {
  return useQuery({
    queryKey: ['seeker-connect'],
    queryFn: () => setUpSeekerConnect(SeekerConnect),
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
  })
}
