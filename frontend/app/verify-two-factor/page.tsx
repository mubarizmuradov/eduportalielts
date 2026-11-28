import { Suspense } from 'react';
import { AccountAuthScreen } from '@/components/AccountAuth';
import { Loading } from '@/components/ui';
export default function Page() { return <Suspense fallback={<Loading />}><AccountAuthScreen mode="verify-two-factor" /></Suspense>; }
