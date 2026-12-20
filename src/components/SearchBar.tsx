'use client';

import { memo } from 'react';
import { Search } from 'lucide-react';
import { TextInput } from '@/components/TextInput';

interface SearchBarProps {
    value: string;
    onChange: (value: string) => void;
    id?: string;
    placeholder?: string;
}

export const SearchBar = memo(({ value, onChange, id, placeholder = 'Search' }: SearchBarProps) => (
    <TextInput
        id={id}
        value={value}
        onChange={onChange}
        onClear={() => onChange('')}
        // Esc (a controller's B) clears the search first; only an empty box lets it close the panel.
        onKeyDown={e => {
            if (e.key === 'Escape' && value) { e.preventDefault(); e.stopPropagation(); onChange(''); }
        }}
        leftIcon={<Search className="w-4 h-4" />}
        placeholder={placeholder}
        ariaLabel={placeholder}
        padSearch
    />
));

SearchBar.displayName = 'SearchBar';
