<template>
  <div
    class="handwritten-text"
    :style="{ width: width ? width + 'px' : '100%', opacity: opacity }"
  >
    <svg
      :viewBox="svgViewBox"
      ref="svgRef"
      class="magic-svg"
      width="100%"
      height="100%"
      preserveAspectRatio="xMidYMid meet"
    >
      <defs>
        <filter id="neonGlow" x="-200%" y="-200%" width="500%" height="500%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="2" result="blur1"/>
          <feGaussianBlur in="SourceGraphic" stdDeviation="6" result="blur2"/>
          <feGaussianBlur in="SourceGraphic" stdDeviation="12" result="blur3"/>
          <feColorMatrix
            type="matrix"
            values="
              1.8 0 0 0 0
              0 1.8 0 0 0
              0 0 1.8 0 0
              0 0 0 1 0"
            result="bright"
          />
          <feMerge>
            <feMergeNode in="blur3"/>
            <feMergeNode in="blur2"/>
            <feMergeNode in="blur1"/>
            <feMergeNode in="bright"/>
            <feMergeNode in="SourceGraphic"/>
          </feMerge>
        </filter>

        <linearGradient v-if="useGradient" :id="gradientId" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" :stop-color="currentGradient[0]" />
          <stop offset="100%" :stop-color="currentGradient[1]" />
        </linearGradient>
      </defs>

      <!-- translate group so viewBox origin is 0,0 while preserving original path coords -->
      <g :transform="`translate(${_viewBoxOffset.x ? -_viewBoxOffset.x : 0}, ${_viewBoxOffset.y ? -_viewBoxOffset.y : 0})`">
        <path
          v-for="(p, index) in paths"
          :key="index"
          :d="p.d"
          fill="none"
          :stroke="useGradient ? `url(#${gradientId})` : strokeColor"
          :stroke-width="strokeWidth"
          stroke-linecap="round"
          stroke-linejoin="round"
          ref="letterPaths"
          filter="url(#neonGlow)"
        />
      </g>
    </svg>
  </div>
</template>

<script>
import opentype from "opentype.js";

export default {
  name: "CursiveTraceHeader",
  props: {
    text: { type: String, required: true },
    fontUrl: { type: String, default: "https://cdn.jsdelivr.net/gh/google/fonts@master/ofl/pacifico/Pacifico-Regular.ttf" },
    fontSize: { type: Number, default: 120 },
    width: { type: Number, default: null }, // allow null to make component responsive
    strokeColor: { type: String, default: "#ffffff" },
    strokeWidth: { type: Number, default: 3 },
    duration: { type: Number, default: 4000 },
    fadeDuration: { type: Number, default: 1000 },
    useGradient: { type: Boolean, default: true },
    gradientColors: {
      type: Array,
      default: () => [
        ["#ff00ff", "#00ffff"],
        ["#ff4500", "#ffff00"],
        ["#00ff00", "#00ffff"],
        ["#ff69b4", "#e31212"],
        ["#ff1493", "#00ff7f"],
        ["#1e90ff", "#ff6347"],
        ["#ff8c00", "#00ffff"],
        ["#3887e9", "#ff1493"]
      ]
    }
  },
  data() {
    return {
      paths: [],
      opacity: 1,
      pathLengths: [],
      svgViewBox: "0 0 1000 300",
      gradientId: `grad-${Math.random().toString(36).substr(2, 9)}`,
      currentGradient: ["#ffffff", "#ffffff"],
      cachedFont: null,
      totalLength: 0,
      _viewBoxOffset: { x: 0, y: 0 } // store original vBX/vBY so we can translate paths
    };
  },
  async mounted() {
    await this.initFont();
    this.startLoop();
  },
  methods: {
    async initFont() {
      try {
        this.cachedFont = await opentype.load(this.fontUrl);
      } catch (err) {
        console.error("Font magic failed to load:", err);
      }
    },

    async generatePaths() {
      if (!this.cachedFont) return;
      
      const font = this.cachedFont;
      let x = 0;
      const newPaths = [];
      
      // Tracking boundaries for the dynamic ViewBox
      let xMin = Infinity, xMax = -Infinity;
      let yMin = Infinity, yMax = -Infinity;

      for (const char of this.text) {
        const glyph = font.charToGlyph(char);
        const path = glyph.getPath(x, 0, this.fontSize);
        newPaths.push({ d: path.toPathData(2) });

        path.commands.forEach((cmd) => {
          if (cmd.x !== undefined && cmd.y !== undefined) {
            xMin = Math.min(xMin, cmd.x);
            xMax = Math.max(xMax, cmd.x);
            yMin = Math.min(yMin, cmd.y);
            yMax = Math.max(yMax, cmd.y);
          }
        });
        x += glyph.advanceWidth * (this.fontSize / font.unitsPerEm);
      }

      // Add buffer for the glow filter and stroke width
      const buffer = Math.max(25, this.strokeWidth * 4);
      const vBX = xMin - buffer;
      const vBY = yMin - buffer;
      const vBWidth = (xMax - xMin) + (buffer * 2);
      const vBHeight = (yMax - yMin) + (buffer * 2);

      // Normalize viewBox to start at 0,0 and store offset for translation
      this.svgViewBox = `0 0 ${vBWidth} ${vBHeight}`;
      this._viewBoxOffset = { x: vBX, y: vBY };
      this.paths = newPaths;

      // Wait for DOM render to measure path lengths
      await this.$nextTick();
    },

    computePathLengths() {
      const svgPaths = this.$refs.letterPaths;
      if (!svgPaths) return;

      this.pathLengths = Array.from(svgPaths).map((p) => p.getTotalLength());
      this.totalLength = this.pathLengths.reduce((sum, l) => sum + l, 0);

      svgPaths.forEach((p, i) => {
        p.style.strokeDasharray = this.pathLengths[i];
        p.style.strokeDashoffset = this.pathLengths[i];
      });
    },

    animateBrushFill() {
      return new Promise((resolve) => {
        const svgPaths = this.$refs.letterPaths;
        if (!svgPaths || svgPaths.length === 0) return resolve();

        let startTime = null;

        const frame = (timestamp) => {
          if (!startTime) startTime = timestamp;
          const elapsed = timestamp - startTime;
          const progress = Math.min(elapsed / this.duration, 1);

          let currentProgress = progress * this.totalLength;
          let accumulated = 0;

          svgPaths.forEach((p, i) => {
            const len = this.pathLengths[i];
            const segmentProgress = Math.min(Math.max(currentProgress - accumulated, 0), len);
            p.style.strokeDashoffset = len - segmentProgress;
            accumulated += len;
          });

          if (progress < 1) {
            requestAnimationFrame(frame);
          } else {
            resolve();
          }
        };

        requestAnimationFrame(frame);
      });
    },

    async fadeOut() {
      const start = Date.now();
      return new Promise((resolve) => {
        const tick = () => {
          const now = Date.now();
          const elapsed = now - start;
          this.opacity = Math.max(1 - elapsed / this.fadeDuration, 0);
          if (elapsed < this.fadeDuration) requestAnimationFrame(tick);
          else resolve();
        };
        requestAnimationFrame(tick);
      });
    },

    async startLoop() {
      while (true) {
        this.opacity = 1;
        if (this.useGradient) {
          this.currentGradient = this.gradientColors[Math.floor(Math.random() * this.gradientColors.length)];
        }

        await this.generatePaths();
        this.computePathLengths();
        await this.animateBrushFill();
        await this.delay(1000); // Wait while text is fully visible
        await this.fadeOut();
        await this.delay(200);
      }
    },

    delay(ms) { return new Promise(res => setTimeout(res, ms)); }
  }
};
</script>

<style scoped>
.handwritten-text {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
}

.magic-svg {
  width: 100%;
  height: 100%;
  display: block;
  filter: brightness(1.4) saturate(1.6);
}

/* Optional: keep stroke visually constant regardless of scale
.magic-svg path { vector-effect: non-scaling-stroke; }
*/
</style>
