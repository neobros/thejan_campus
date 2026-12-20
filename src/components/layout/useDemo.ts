import { useSettings } from '@/api/queries'
import { env } from '@/config/env'

/** Both the browser mock and a server running sample content need visible demo notices. */
export function useDemo() {
  const settings = useSettings()
  return env.isDemo || Boolean(settings.demo)
}
