@props(['name', 'labels', 'storageKey' => null, 'keys' => null, 'tell' => null, 'stack' => 0])

{{--
    The Skiffle toggle for Blade. Copy skiffle.js into public/ too.
        <x-skiffle name="card" :labels="['Current', 'Squarer', 'Rounder']" />
    The option showing is on <html> as data-option-<name>, and in Alpine, if the page has it, as $store.options[name].
--}}
@once
    <script src="{{ asset('skiffle.js') }}?v={{ @filemtime(public_path('skiffle.js')) }}" defer></script>
    <script>
        document.addEventListener('alpine:init', () => {
            Alpine.store('options', {})
            document.querySelectorAll('skiffle-toggle').forEach((toggle) => Alpine.store('options')[toggle.name] = toggle.current)
        })
        document.addEventListener('skiffle:change', ({ detail }) => {
            const options = window.Alpine?.store('options')
            if (options) options[detail.name] = detail.option
        })
    </script>
@endonce

<skiffle-toggle
    wire:ignore
    name="{{ $name }}"
    options="{{ implode('|', $labels) }}"
    @if ($storageKey) storage-key="{{ $storageKey }}" @endif
    @if ($keys) keys="{{ $keys }}" @endif
    @if ($tell) tell="{{ $tell }}" @endif
    stack="{{ $stack }}"
></skiffle-toggle>
