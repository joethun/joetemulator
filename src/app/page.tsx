import { Suspense } from 'react';
import { App } from '@/components/App';

export default function Home() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-page" />}>
      <App />
    </Suspense>
  );
}
