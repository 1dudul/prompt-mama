<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import TopBar from './components/TopBar.vue';
import HistoryDrawer from './components/HistoryDrawer.vue';
import TreeCanvas from './components/TreeCanvas.vue';
import OutputPane from './components/OutputPane.vue';
import WorkspaceModal from './components/WorkspaceModal.vue';
import SettingsModal from './components/SettingsModal.vue';
import SkillModal from './components/SkillModal.vue';
import McpModal from './components/McpModal.vue';
import { useSession } from './composables/useSession';

const sidebarOpen = ref(false);
const promptDrawerOpen = ref(false);
const drawerTab = ref<'node' | 'total'>('node');
const settingsOpen = ref(false);
const settingsInitialTab = ref<'api' | 'limits' | 'general'>('api');
const workspaceOpen = ref(false);
const skillsOpen = ref(false);
const mcpOpen = ref(false);

const { activeSession, statusToast, instantAssemblePrompt, copyFinalPrompt } = useSession();

function openSettings(tab: 'api' | 'limits' | 'general' = 'api') {
  settingsInitialTab.value = tab;
  settingsOpen.value = true;
}

function handleInspectNode() {
  drawerTab.value = 'node';
  promptDrawerOpen.value = true;
}

function handleGeneratePrompt() {
  drawerTab.value = 'total';
  promptDrawerOpen.value = true;
  if (!activeSession.value.finalPrompt || activeSession.value.treeDirty) {
    instantAssemblePrompt();
  }
}

function handleGlobalKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    settingsOpen.value = false;
    workspaceOpen.value = false;
    skillsOpen.value = false;
    mcpOpen.value = false;
  } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'c') {
    e.preventDefault();
    copyFinalPrompt(false);
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleGlobalKeydown);
});

onUnmounted(() => {
  window.removeEventListener('keydown', handleGlobalKeydown);
});
</script>

<template>
  <div class="h-screen w-screen flex flex-col overflow-hidden bg-[var(--bg-canvas)]">
    <TopBar
      :sidebar-open="sidebarOpen"
      @toggle-sidebar="sidebarOpen = !sidebarOpen"
      @open-settings="openSettings"
      @open-workspace="workspaceOpen = true"
      @open-skills="skillsOpen = true"
      @open-mcp="mcpOpen = true"
    />

    <div class="flex-1 min-h-0 flex overflow-hidden relative">
      <HistoryDrawer v-if="sidebarOpen" />

      <main class="flex-1 min-w-0 min-h-0 flex overflow-hidden">
        <div class="flex-1 min-w-0 min-h-0 relative">
          <TreeCanvas
            @inspect-node="handleInspectNode"
            @generate-prompt="handleGeneratePrompt"
            @need-api-key="openSettings('api')"
          />
        </div>

        <aside
          v-if="promptDrawerOpen"
          class="w-[450px] max-w-[46vw] shrink-0 h-full border-l border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-[-4px_0_24px_rgba(0,0,0,0.04)] z-20"
        >
          <OutputPane
            :preferred-tab="drawerTab"
            @close="promptDrawerOpen = false"
          />
        </aside>
      </main>
    </div>

    <WorkspaceModal :open="workspaceOpen" @close="workspaceOpen = false" />
    <SkillModal :open="skillsOpen" @close="skillsOpen = false" />
    <McpModal :open="mcpOpen" @close="mcpOpen = false" />
    <SettingsModal
      :open="settingsOpen"
      :initial-tab="settingsInitialTab"
      @close="settingsOpen = false"
    />

    <Transition
      enter-active-class="transition duration-150 ease-out"
      enter-from-class="opacity-0 -translate-y-1"
      enter-to-class="opacity-100 translate-y-0"
      leave-active-class="transition duration-150 ease-in"
      leave-from-class="opacity-100 translate-y-0"
      leave-to-class="opacity-0 -translate-y-1"
    >
      <div
        v-if="statusToast"
        class="fixed top-14 right-4 z-50 pointer-events-none px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] shadow-md text-xs text-[var(--text-primary)]"
      >
        {{ statusToast }}
      </div>
    </Transition>
  </div>
</template>
