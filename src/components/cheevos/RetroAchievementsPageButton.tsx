import { ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { raGamePageUrl } from '@/lib/cheevos/types';

/** Opens the game's page on retroachievements.org. */
export function RetroAchievementsPageButton({ gameId }: { gameId: number }) {
    return (
        <Button onClick={() => window.open(raGamePageUrl(gameId), '_blank', 'noopener,noreferrer')} data-pad-nodefault>
            game page
            <ExternalLink className="w-4 h-4" strokeWidth={1.75} />
        </Button>
    );
}
