<script setup>
import Mouse from './components/MouseIcon.vue'
import Nav from './components/Nav.vue';
import Live from './components/LiveBackground.vue';

</script>

<template>

  <div id="app-wrapper">

    <!-- Live Interface -->
    <Live ref="liveInterface" 
    src = "/models/gltf/art_gallery.glb" 
    :cameraPose="{ position:[14,1,-3], quaternion:[0,0,0,1] }"
    :bounds="{ min: [-14,0,-4], max: [15,3.5,4] }"
    />

     <!-- Mouse icon -->
    <div class="mouse-icon">
        <Mouse mode ="canvas" />
    </div>

    <!-- Navigation -->
    <div class="navigation">
      <Nav />
    </div>
    
  </div>
</template>

<style scoped>
/* Make body and app wrapper full height */
/* Reset root and avoid default margins */
/* --- Lock the document (this is what actually removes scrollbars) --- */
/* --- Lock the document --- */
html, body {
  margin: 0;
  padding: 0;
  height: 100%;
  overflow: hidden; /* no scrollbars */
  box-sizing: border-box;
}

/* --- Override imported body rules --- */
body {
  min-height: 100%; /* override min-height: 100vh */
  display: block !important; /* override flex from media query */
  place-items: initial !important;
}

/* --- Navigation must not force horizontal overflow --- */
.navigation {
  position: absolute;
  top: 1rem;
  right: 1rem;
  z-index: 20;

  max-width: calc(100vw - 2rem);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

/* --- Global safety: prevent any child from forcing overflow --- */
* {
  max-width: 100%;
  min-width: 0;
  box-sizing: border-box;
}

</style>
