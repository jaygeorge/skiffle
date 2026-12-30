<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import './skiffle.js';

// The Skiffle toggle for Vue 3. v-model is the option showing, counted from 0, like the options array.
//     <Skiffle v-model="look" name="card" :options="['Current', 'Squarer', 'Rounder']" />
const props = defineProps({
    name: { type: String, required: true },
    options: { type: Array, required: true },
    /** Where the choice is saved: a new key for each round */
    storageKey: { type: String, default: undefined },
    /** Your own shortcuts, such as "next=j pick=k" */
    keys: { type: String, default: undefined },
    /** The address from scripts/wait.mjs, to tell your agent about a pick */
    tell: { type: String, default: undefined },
    /** 0 for the bottom toggle, 1 for the one above it, and so on */
    stack: { type: Number, default: 0 },
});
const model = defineModel({ type: Number, default: 0 });
const labels = computed(() => props.options.join('|'));

// Dark when the page has a .dark class, whatever the system is set to
const dark = ref(document.documentElement.classList.contains('dark'));
const observer = new MutationObserver(() => (dark.value = document.documentElement.classList.contains('dark')));
onMounted(() => observer.observe(document.documentElement, { attributeFilter: ['class'] }));
onBeforeUnmount(() => observer.disconnect());
</script>

<template>
    <!-- In <body>, so nothing on the page can clip it. As a dynamic component, so Vue doesn't need telling it's a custom element -->
    <Teleport to="body">
        <component
            is="skiffle-toggle"
            :name="name"
            :options="labels"
            :storage-key="storageKey"
            :keys="keys"
            :tell="tell"
            :stack="stack"
            :theme="dark ? 'dark' : 'light'"
            @skiffle:change="model = $event.detail.option - 1"
            @pointerdown.stop
        />
    </Teleport>
</template>
