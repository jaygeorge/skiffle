// Temporary: one switch for every changed spot, to show a change in place. Never commit it.
//     <Skiffle v-model="beforeAfter" name="before-after" :options="['Before', 'After']" />
import { ref } from 'vue';

export const beforeAfter = ref(1);
/** Before's value or After's, whichever is showing: classes, text, or a condition */
export const ba = (before, after) => (beforeAfter.value === 0 ? before : after);
