import {
  BorderStyle,
  EditState,
  HSL_CHANNELS,
  HSLState,
  VSCOPreset,
} from '../types/editor';
import { VSCO_PRESET_MAP } from '../data/vscoPresets';
import { buildCurveLUTTexture } from './spline';

const VERTEX_SHADER_SRC = `#version 300 es
precision highp float;

in vec2 a_pos;
out vec2 v_uv;

void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_SRC = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 outColor;

uniform sampler2D u_image;
uniform sampler2D u_userCurve;
uniform sampler2D u_presetCurve;

uniform vec2 u_srcSize;
uniform vec2 u_outSize;
uniform vec4 u_cropRect;      // x, y, w, h in rotated normalized space
uniform int u_rotate90;       // 0, 1, 2, 3 (multiples of 90 deg CW)
uniform float u_straighten;   // radians
uniform vec2 u_flip;          // 1.0 or -1.0
uniform float u_compareSplit; // < 0 disabled, 0..1 split position
uniform int u_showOriginal;   // 1 = show original

// User Basic & RAW Tone
uniform float u_exposure;
uniform float u_contrast;
uniform float u_highlights;
uniform float u_shadows;
uniform float u_whites;
uniform float u_blacks;
uniform float u_temperature;
uniform float u_tint;
uniform float u_vibrance;
uniform float u_saturation;
uniform float u_skinTone;
uniform float u_clarity;
uniform float u_dehaze;
uniform float u_sharpen;

// User 8-channel HSL
uniform vec3 u_userHsl[8];

// User Split Tone
uniform vec4 u_userSplit; // shadowHue(0..1), shadowSat, highlightHue(0..1), highlightSat
uniform float u_userSplitBalance;

// User Film Finishing
uniform float u_fade;
uniform float u_grainAmount;
uniform float u_grainSize;
uniform float u_grainRoughness;
uniform float u_halation;
uniform float u_vignetteAmount;
uniform float u_vignetteMidpoint;
uniform float u_vignetteFeather;

// VSCO Preset Uniforms
uniform float u_presetStrength; // 0..1
uniform float u_presetCharacter; // -1..1
uniform float u_presetWarmth;    // -1..1
uniform float u_pExposure;
uniform float u_pContrast;
uniform float u_pHighlights;
uniform float u_pShadows;
uniform float u_pWhites;
uniform float u_pBlacks;
uniform float u_pTemperature;
uniform float u_pTint;
uniform float u_pSaturation;
uniform float u_pVibrance;
uniform float u_pClarity;
uniform float u_pFade;
uniform float u_pGrain;
uniform float u_pVignette;
uniform float u_pHalation;
uniform mat3 u_pColorMatrix;
uniform vec3 u_pHsl[8];
uniform vec4 u_pSplit;
uniform float u_pSplitBalance;
uniform int u_pIsMono;
uniform vec3 u_pMonoWeights;
uniform vec3 u_pMonoTint;

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

float getLuma(vec3 c) {
  return dot(c, LUMA);
}

vec3 rgb2hsl(vec3 c) {
  float maxC = max(c.r, max(c.g, c.b));
  float minC = min(c.r, min(c.g, c.b));
  float h = 0.0;
  float s = 0.0;
  float l = 0.5 * (maxC + minC);
  float d = maxC - minC;
  if (d > 1e-5) {
    s = l > 0.5 ? d / (2.0 - maxC - minC) : d / max(maxC + minC, 1e-5);
    if (maxC == c.r) {
      h = (c.g - c.b) / d + (c.g < c.b ? 6.0 : 0.0);
    } else if (maxC == c.g) {
      h = (c.b - c.r) / d + 2.0;
    } else {
      h = (c.r - c.g) / d + 4.0;
    }
    h /= 6.0;
  }
  return vec3(h, s, l);
}

float hue2rgb(float p, float q, float t) {
  if (t < 0.0) t += 1.0;
  if (t > 1.0) t -= 1.0;
  if (t < 1.0 / 6.0) return p + (q - p) * 6.0 * t;
  if (t < 0.5) return q;
  if (t < 2.0 / 3.0) return p + (q - p) * (2.0 / 3.0 - t) * 6.0;
  return p;
}

vec3 hsl2rgb(vec3 hsl) {
  float h = fract(hsl.x);
  float s = clamp(hsl.y, 0.0, 1.0);
  float l = clamp(hsl.z, 0.0, 1.0);
  if (s < 1e-5) return vec3(l);
  float q = l < 0.5 ? l * (1.0 + s) : l + s - l * s;
  float p = 2.0 * l - q;
  return vec3(
    hue2rgb(p, q, h + 1.0 / 3.0),
    hue2rgb(p, q, h),
    hue2rgb(p, q, h - 1.0 / 3.0)
  );
}

vec3 applyWhiteBalance(vec3 c, float temp, float tint) {
  // Perceptual Bradford-inspired warm/cool & green/magenta balance
  float t = temp * 0.22;
  float g = tint * 0.16;
  vec3 mult = vec3(
    1.0 + t * 0.65 + g * 0.28,
    1.0 - g * 0.42 + t * 0.08,
    1.0 - t * 0.68 + g * 0.28
  );
  float origLum = getLuma(c);
  vec3 balanced = max(c * mult, vec3(0.0));
  float newLum = max(getLuma(balanced), 1e-5);
  // Partially preserve luminance so WB doesn't radically shift exposure
  return mix(balanced, balanced * (origLum / newLum), 0.55);
}

vec3 applyExposure(vec3 c, float ev) {
  if (abs(ev) < 1e-4) return c;
  // Approximate linear space for accurate photographic EV stops
  vec3 lin = pow(max(c, vec3(0.0)), vec3(2.2));
  lin *= pow(2.0, ev);
  // Soft filmic shoulder rolloff above 0.92 to prevent harsh digital clipping
  vec3 rolled = mix(lin, lin / (1.0 + max(lin - 0.9, vec3(0.0)) * 0.65), step(vec3(0.9), lin));
  return pow(clamp(rolled, 0.0, 1.0), vec3(1.0 / 2.2));
}

vec3 applyToneBasic(
  vec3 c,
  float contrast,
  float highlights,
  float shadows,
  float whites,
  float blacks
) {
  float lum = getLuma(c);

  // Shadows & Highlights (luminance-masked, hue-preserving)
  if (abs(shadows) > 1e-4) {
    float sMask = pow(1.0 - clamp(lum, 0.0, 1.0), 2.1);
    float lift = shadows * 0.42 * sMask;
    c += vec3(lift) * (0.35 + 0.65 * c);
  }
  if (abs(highlights) > 1e-4) {
    float hMask = pow(clamp(lum, 0.0, 1.0), 1.9);
    float shift = highlights * 0.38 * hMask;
    c += vec3(shift);
  }

  // Blacks & Whites (extreme toe & shoulder)
  if (abs(blacks) > 1e-4) {
    float bMask = pow(1.0 - clamp(lum, 0.0, 1.0), 3.4);
    c += vec3(blacks * 0.25 * bMask);
  }
  if (abs(whites) > 1e-4) {
    float wMask = pow(clamp(lum, 0.0, 1.0), 3.0);
    c += vec3(whites * 0.28 * wMask);
  }

  c = clamp(c, 0.0, 1.0);

  // Smooth S-curve contrast around perceptual midpoint
  if (abs(contrast) > 1e-4) {
    float k = contrast * 0.55;
    vec3 sCurve = c * c * (3.0 - 2.0 * c);
    if (k > 0.0) {
      c = mix(c, sCurve, clamp(k, 0.0, 1.0));
      if (k > 0.45) {
        vec3 s2 = c * c * (3.0 - 2.0 * c);
        c = mix(c, s2, clamp((k - 0.45) * 0.7, 0.0, 0.6));
      }
    } else {
      c = mix(c, vec3(0.5), clamp(-k * 0.55, 0.0, 0.55));
    }
  }

  return clamp(c, 0.0, 1.0);
}

vec3 applyDehaze(vec3 c, float dehaze) {
  if (abs(dehaze) < 1e-4) return c;
  float minCh = min(c.r, min(c.g, c.b));
  if (dehaze > 0.0) {
    float amount = dehaze * 0.35;
    c = (c - minCh * amount * 0.65) / max(1.0 - amount * 0.5, 0.4);
    float l = getLuma(c);
    c = mix(vec3(l), c, 1.0 + dehaze * 0.22);
  } else {
    float haze = -dehaze * 0.32;
    c = mix(c, vec3(0.82, 0.85, 0.88), haze * (1.0 - getLuma(c) * 0.4));
  }
  return clamp(c, 0.0, 1.0);
}

vec3 applyVibranceAndSat(vec3 c, float vibrance, float sat, float skinTone) {
  // Vibrance: boosts low-sat colors more while protecting orange skin tones
  if (abs(vibrance) > 1e-4) {
    float maxC = max(c.r, max(c.g, c.b));
    float minC = min(c.r, min(c.g, c.b));
    float currentSat = maxC - minC;
    float skinProtect = 1.0 - 0.45 * smoothstep(0.0, 0.25, c.r - c.b) * smoothstep(0.0, 0.18, c.g - c.b);
    float boost = vibrance * (1.0 - currentSat) * skinProtect * 0.85;
    float l = getLuma(c);
    c = mix(vec3(l), c, max(0.0, 1.0 + boost));
  }

  // Uniform perceptual saturation
  if (abs(sat) > 1e-4) {
    float l = getLuma(c);
    c = mix(vec3(l), c, max(0.0, 1.0 + sat));
  }

  // VSCO Signature Skin Tone (-6..+6 normalized to -1..1)
  if (abs(skinTone) > 1e-4) {
    vec3 hsl = rgb2hsl(clamp(c, 0.0, 1.0));
    float hDeg = hsl.x * 360.0;
    float dSkin = abs(mod(hDeg - 26.0 + 180.0, 360.0) - 180.0);
    float weight = exp(-(dSkin * dSkin) / (2.0 * 24.0 * 24.0)) * smoothstep(0.05, 0.25, hsl.y);
    hsl.x = fract(hsl.x + (skinTone * 14.0 / 360.0) * weight);
    c = hsl2rgb(hsl);
  }

  return clamp(c, 0.0, 1.0);
}

vec3 apply8ChannelHSL(vec3 c, vec3 hslBands[8]) {
  // Fast exit check happens via caller or minimal cost
  vec3 hsl = rgb2hsl(clamp(c, 0.0, 1.0));
  if (hsl.y < 0.015) return c;

  float centers[8] = float[8](0.0, 30.0, 60.0, 120.0, 180.0, 230.0, 275.0, 320.0);
  float widths[8]  = float[8](34.0, 28.0, 36.0, 50.0, 44.0, 44.0, 40.0, 38.0);

  float hDeg = hsl.x * 360.0;
  float dh = 0.0;
  float ds = 0.0;
  float dl = 0.0;

  for (int i = 0; i < 8; i++) {
    vec3 adj = hslBands[i];
    if (abs(adj.x) + abs(adj.y) + abs(adj.z) < 1e-4) continue;
    float dist = abs(mod(hDeg - centers[i] + 180.0, 360.0) - 180.0);
    float w = clamp(1.0 - dist / widths[i], 0.0, 1.0);
    w = w * w * (3.0 - 2.0 * w);
    dh += adj.x * w;
    ds += adj.y * w;
    dl += adj.z * w;
  }

  float satGate = smoothstep(0.02, 0.14, hsl.y);
  hsl.x = fract(hsl.x + (dh * 30.0 / 360.0) * satGate);
  hsl.y = clamp(hsl.y * (1.0 + ds * 0.85), 0.0, 1.0);
  hsl.z = clamp(hsl.z + dl * 0.28 * satGate * (1.0 - abs(hsl.z * 2.0 - 1.0) * 0.45), 0.0, 1.0);

  return hsl2rgb(hsl);
}

vec3 applySplitToning(vec3 c, vec4 splitParams, float balance) {
  float sSat = splitParams.y;
  float hSat = splitParams.w;
  if (sSat < 1e-4 && hSat < 1e-4) return c;

  float lum = getLuma(c);
  float pivot = clamp(0.5 - balance * 0.35, 0.12, 0.88);
  float shadowWeight = 1.0 - smoothstep(0.0, pivot + 0.22, lum);
  float highWeight = smoothstep(pivot - 0.22, 1.0, lum);

  vec3 sColor = hsl2rgb(vec3(splitParams.x, 0.72, 0.5));
  vec3 hColor = hsl2rgb(vec3(splitParams.z, 0.72, 0.5));

  // Soft-light style chromatic tinting
  vec3 sTinted = mix(c, c + (sColor - 0.5) * 0.32 * (1.0 - lum * 0.4), shadowWeight * sSat * 0.9);
  vec3 hTinted = mix(sTinted, sTinted + (hColor - 0.5) * 0.32 * (0.4 + lum * 0.6), highWeight * hSat * 0.9);
  return clamp(hTinted, 0.0, 1.0);
}

vec3 applyCurveTex(vec3 c, sampler2D curveTex) {
  c = clamp(c, 0.0, 1.0);
  float r = texture(curveTex, vec2(c.r, 0.5)).r;
  float g = texture(curveTex, vec2(c.g, 0.5)).g;
  float b = texture(curveTex, vec2(c.b, 0.5)).b;
  return vec3(r, g, b);
}

vec3 applyFade(vec3 c, float fade) {
  if (fade < 1e-4) return c;
  float floorVal = fade * 0.14;
  float ceilVal = 1.0 - fade * 0.04;
  return clamp(floorVal + c * (ceilVal - floorVal), 0.0, 1.0);
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// Compute source UV from output UV accounting for crop, straighten, rotate90, and flip
vec2 mapOutputUVToSource(vec2 outUv) {
  // 1. Apply crop rectangle in rotated normalized space
  vec2 rotUv = u_cropRect.xy + outUv * u_cropRect.zw;

  // 2. Apply straighten rotation around (0.5, 0.5) with aspect-correct auto-scale
  if (abs(u_straighten) > 1e-4) {
    float rotAspect = (u_rotate90 == 1 || u_rotate90 == 3)
      ? (u_srcSize.y / max(u_srcSize.x, 1.0))
      : (u_srcSize.x / max(u_srcSize.y, 1.0));
    float c = cos(u_straighten);
    float s = sin(u_straighten);
    // Auto zoom factor to keep image filling frame cleanly
    float ca = abs(c);
    float sa = abs(s);
    float zoom = max(ca + sa * rotAspect, ca + sa / max(rotAspect, 1e-4));
    vec2 p = rotUv - 0.5;
    p.x *= rotAspect;
    p /= zoom;
    vec2 rp = vec2(p.x * c - p.y * s, p.x * s + p.y * c);
    rp.x /= rotAspect;
    rotUv = rp + 0.5;
  }

  // 3. Apply flip
  if (u_flip.x < 0.0) rotUv.x = 1.0 - rotUv.x;
  if (u_flip.y < 0.0) rotUv.y = 1.0 - rotUv.y;

  // 4. Inverse 90-degree clockwise rotations
  vec2 srcUv = rotUv;
  if (u_rotate90 == 1) {
    srcUv = vec2(rotUv.y, 1.0 - rotUv.x);
  } else if (u_rotate90 == 2) {
    srcUv = vec2(1.0 - rotUv.x, 1.0 - rotUv.y);
  } else if (u_rotate90 == 3) {
    srcUv = vec2(1.0 - rotUv.y, rotUv.x);
  }

  return srcUv;
}

void main() {
  // Flip Y because HTML canvas / ImageBitmap has top-left origin
  vec2 screenUv = vec2(v_uv.x, 1.0 - v_uv.y);
  vec2 srcUv = mapOutputUVToSource(screenUv);

  if (srcUv.x < 0.0 || srcUv.x > 1.0 || srcUv.y < 0.0 || srcUv.y > 1.0) {
    outColor = vec4(0.035, 0.035, 0.04, 1.0);
    return;
  }

  vec3 orig = texture(u_image, srcUv).rgb;

  // Original comparison mode (hold-to-compare OR left of split line)
  if (u_showOriginal == 1 || (u_compareSplit >= 0.0 && screenUv.x < u_compareSplit)) {
    outColor = vec4(orig, 1.0);
    return;
  }

  vec3 color = orig;
  vec2 texel = 1.0 / max(u_srcSize, vec2(1.0));

  // ===== Stage 1: Spatial Presence (Sharpen, Clarity, 35mm Halation) =====
  float effClarity = u_clarity + u_pClarity * u_presetStrength;
  float effHalation = clamp(u_halation + u_pHalation * u_presetStrength, 0.0, 1.0);

  if (u_sharpen > 1e-4 || abs(effClarity) > 1e-4 || effHalation > 1e-4) {
    vec3 blurSmall = (
      texture(u_image, srcUv + vec2(-texel.x, 0.0)).rgb +
      texture(u_image, srcUv + vec2( texel.x, 0.0)).rgb +
      texture(u_image, srcUv + vec2(0.0, -texel.y)).rgb +
      texture(u_image, srcUv + vec2(0.0,  texel.y)).rgb
    ) * 0.25;

    if (u_sharpen > 1e-4) {
      vec3 detail = color - blurSmall;
      float detailLum = getLuma(detail);
      color = clamp(color + vec3(detailLum) * (u_sharpen * 1.15), 0.0, 1.0);
    }

    if (abs(effClarity) > 1e-4 || effHalation > 1e-4) {
      vec2 r2 = texel * 3.5;
      vec3 blurWide = (
        texture(u_image, srcUv + vec2(-r2.x, -r2.y)).rgb +
        texture(u_image, srcUv + vec2( r2.x, -r2.y)).rgb +
        texture(u_image, srcUv + vec2(-r2.x,  r2.y)).rgb +
        texture(u_image, srcUv + vec2( r2.x,  r2.y)).rgb +
        texture(u_image, srcUv + vec2(-r2.x * 1.6, 0.0)).rgb +
        texture(u_image, srcUv + vec2( r2.x * 1.6, 0.0)).rgb +
        texture(u_image, srcUv + vec2(0.0, -r2.y * 1.6)).rgb +
        texture(u_image, srcUv + vec2(0.0,  r2.y * 1.6)).rgb
      ) * 0.125;

      if (abs(effClarity) > 1e-4) {
        float lum = getLuma(color);
        float midMask = 4.0 * lum * (1.0 - lum);
        color = clamp(color + (color - blurWide) * (effClarity * 0.52 * midMask), 0.0, 1.0);
      }

      if (effHalation > 1e-4) {
        float wideLum = getLuma(blurWide);
        float halo = smoothstep(0.76, 1.0, wideLum) * effHalation * 0.36;
        color = clamp(color + vec3(1.0, 0.28, 0.06) * halo, 0.0, 1.0);
      }
    }
  }

  // ===== Stage 2: User RAW Exposure, WB, Dehaze, Basic Tone =====
  color = applyExposure(color, u_exposure);
  color = applyWhiteBalance(color, u_temperature, u_tint);
  color = applyDehaze(color, u_dehaze);
  color = applyToneBasic(color, u_contrast, u_highlights, u_shadows, u_whites, u_blacks);

  // ===== Stage 3: User Vibrance, Saturation, VSCO Skin Tone =====
  color = applyVibranceAndSat(color, u_vibrance, u_saturation, u_skinTone);

  // ===== Stage 4: User 8-Channel HSL =====
  color = apply8ChannelHSL(color, u_userHsl);

  // ===== Stage 5: VSCO Film Preset Emulation Engine =====
  if (u_presetStrength > 0.001) {
    vec3 p = color;
    float charScale = 1.0 + u_presetCharacter * 0.4;

    p = applyExposure(p, u_pExposure);
    p = applyWhiteBalance(p, u_pTemperature + u_presetWarmth * 0.45, u_pTint);
    p = applyToneBasic(
      p,
      u_pContrast * charScale,
      u_pHighlights,
      u_pShadows,
      u_pWhites,
      u_pBlacks
    );

    // Film dye spectral crosstalk matrix
    p = clamp(u_pColorMatrix * p, 0.0, 1.0);

    // Preset HSL dye shifts
    p = apply8ChannelHSL(p, u_pHsl);

    // Preset Vibrance & Saturation
    p = applyVibranceAndSat(p, u_pVibrance, u_pSaturation, 0.0);

    // Preset Film Tone Curves (RGB + R/G/B LUT)
    p = applyCurveTex(p, u_presetCurve);

    // Preset Split Toning
    p = applySplitToning(p, u_pSplit, u_pSplitBalance);

    // Preset Silver-Halide Monochrome Emulsion (B1, B5, X1)
    if (u_pIsMono == 1) {
      float mono = clamp(dot(p, u_pMonoWeights), 0.0, 1.0);
      p = clamp(vec3(mono) * u_pMonoTint, 0.0, 1.0);
    }

    // Preset Matte Fade
    p = applyFade(p, clamp(u_pFade * charScale, 0.0, 1.0));

    // Blend smoothly by VSCO 0..12 Strength
    color = mix(color, p, u_presetStrength);
  }

  // ===== Stage 6: User Custom RGB/R/G/B Tone Curves =====
  color = applyCurveTex(color, u_userCurve);

  // ===== Stage 7: User Split Toning =====
  color = applySplitToning(color, u_userSplit, u_userSplitBalance);

  // ===== Stage 8: Finishing — Fade, Film Grain, Vignette =====
  color = applyFade(color, u_fade);

  float totalGrain = clamp(u_grainAmount + u_pGrain * u_presetStrength, 0.0, 1.0);
  if (totalGrain > 1e-4) {
    float grainPx = mix(1.0, 3.2, u_grainSize);
    vec2 cell = floor((screenUv * u_outSize) / grainPx);
    float n1 = hash12(cell + vec2(17.3, 41.7)) - 0.5;
    float n2 = hash12(cell * 0.5 + vec2(83.1, 19.4)) - 0.5;
    float noise = mix(n1, n2, u_grainRoughness * 0.55);
    float lum = getLuma(color);
    // Natural silver-halide grain density curve (strongest in shadows/mids, delicate in whites)
    float density = 1.0 - pow(abs(lum - 0.42), 1.6) * 1.15;
    color = clamp(color + vec3(noise * totalGrain * 0.24 * max(density, 0.2)), 0.0, 1.0);
  }

  float totalVig = clamp(u_vignetteAmount + u_pVignette * u_presetStrength, -1.0, 1.0);
  if (abs(totalVig) > 1e-4) {
    vec2 distVec = (screenUv - 0.5) * 2.0;
    float dist = length(distVec);
    float inner = mix(0.2, 0.9, u_vignetteMidpoint);
    float feather = mix(0.18, 0.85, u_vignetteFeather);
    float vigMask = smoothstep(inner, inner + feather, dist);
    if (totalVig < 0.0) {
      color *= 1.0 - vigMask * (-totalVig) * 0.78;
    } else {
      color = mix(color, vec3(1.0), vigMask * totalVig * 0.55);
    }
  }

  outColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}
`;

export interface HistogramData {
  r: Uint32Array;
  g: Uint32Array;
  b: Uint32Array;
  l: Uint32Array;
  max: number;
}

const IDENTITY_MATRIX = new Float32Array([
  1, 0, 0,
  0, 1, 0,
  0, 0, 1,
]);

export class WebGLPhotoEngine {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private imageTex: WebGLTexture;
  private userCurveTex: WebGLTexture;
  private presetCurveTex: WebGLTexture;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};

  private srcWidth = 1;
  private srcHeight = 1;
  private lastUserCurveSig = '';
  private lastPresetCurveId: string | null = '__init__';

  // Offscreen histogram scratch canvas
  private histCanvas: HTMLCanvasElement;
  private histCtx: CanvasRenderingContext2D;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      preserveDrawingBuffer: true,
      antialias: false,
      premultipliedAlpha: false,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      throw new Error('WebGL2 is required for the GPU photo engine.');
    }
    this.gl = gl;

    this.program = this.createProgram(VERTEX_SHADER_SRC, FRAGMENT_SHADER_SRC);
    this.vao = this.createQuadVAO();
    this.imageTex = this.createTexture(gl.LINEAR);
    this.userCurveTex = this.createLUTTexture();
    this.presetCurveTex = this.createLUTTexture();

    this.cacheUniforms();

    this.histCanvas = document.createElement('canvas');
    this.histCanvas.width = 128;
    this.histCanvas.height = 128;
    this.histCtx = this.histCanvas.getContext('2d', { willReadFrequently: true })!;
  }

  private compileShader(type: number, source: string): WebGLShader {
    const gl = this.gl;
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(`Shader compile error: ${log}`);
    }
    return shader;
  }

  private createProgram(vsSrc: string, fsSrc: string): WebGLProgram {
    const gl = this.gl;
    const vs = this.compileShader(gl.VERTEX_SHADER, vsSrc);
    const fs = this.compileShader(gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog);
      throw new Error(`Program link error: ${log}`);
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return prog;
  }

  private createQuadVAO(): WebGLVertexArrayObject {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );
    const loc = gl.getAttribLocation(this.program, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    return vao;
  }

  private createTexture(filter: number): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    return tex;
  }

  private createLUTTexture(): WebGLTexture {
    const gl = this.gl;
    const tex = this.createTexture(gl.LINEAR);
    const identity = buildCurveLUTTexture({});
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, identity);
    return tex;
  }

  private cacheUniforms() {
    const gl = this.gl;
    const names = [
      'u_image', 'u_userCurve', 'u_presetCurve',
      'u_srcSize', 'u_outSize', 'u_cropRect', 'u_rotate90', 'u_straighten', 'u_flip',
      'u_compareSplit', 'u_showOriginal',
      'u_exposure', 'u_contrast', 'u_highlights', 'u_shadows', 'u_whites', 'u_blacks',
      'u_temperature', 'u_tint', 'u_vibrance', 'u_saturation', 'u_skinTone',
      'u_clarity', 'u_dehaze', 'u_sharpen',
      'u_userHsl', 'u_userSplit', 'u_userSplitBalance',
      'u_fade', 'u_grainAmount', 'u_grainSize', 'u_grainRoughness', 'u_halation',
      'u_vignetteAmount', 'u_vignetteMidpoint', 'u_vignetteFeather',
      'u_presetStrength', 'u_presetCharacter', 'u_presetWarmth',
      'u_pExposure', 'u_pContrast', 'u_pHighlights', 'u_pShadows', 'u_pWhites', 'u_pBlacks',
      'u_pTemperature', 'u_pTint', 'u_pSaturation', 'u_pVibrance', 'u_pClarity',
      'u_pFade', 'u_pGrain', 'u_pVignette', 'u_pHalation',
      'u_pColorMatrix', 'u_pHsl', 'u_pSplit', 'u_pSplitBalance',
      'u_pIsMono', 'u_pMonoWeights', 'u_pMonoTint',
    ];
    for (const n of names) {
      this.uniforms[n] = gl.getUniformLocation(this.program, n);
    }
  }

  public setImage(source: HTMLCanvasElement | ImageBitmap) {
    const gl = this.gl;
    this.srcWidth = source.width;
    this.srcHeight = source.height;
    gl.bindTexture(gl.TEXTURE_2D, this.imageTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  }

  public getOutputDimensions(state: EditState, maxDim?: number): { width: number; height: number } {
    const rot90 = ((state.crop.rotate90 % 360) + 360) % 360;
    const isSwapped = rot90 === 90 || rot90 === 270;
    const baseW = isSwapped ? this.srcHeight : this.srcWidth;
    const baseH = isSwapped ? this.srcWidth : this.srcHeight;

    let outW = Math.max(1, Math.round(baseW * state.crop.width));
    let outH = Math.max(1, Math.round(baseH * state.crop.height));

    if (maxDim && (outW > maxDim || outH > maxDim)) {
      const scale = maxDim / Math.max(outW, outH);
      outW = Math.max(1, Math.round(outW * scale));
      outH = Math.max(1, Math.round(outH * scale));
    }
    return { width: outW, height: outH };
  }

  private packHSL(hsl: HSLState): Float32Array {
    const arr = new Float32Array(24);
    HSL_CHANNELS.forEach((ch, idx) => {
      const v = hsl[ch.key];
      arr[idx * 3 + 0] = v.h / 100;
      arr[idx * 3 + 1] = v.s / 100;
      arr[idx * 3 + 2] = v.l / 100;
    });
    return arr;
  }

  private packPresetHSL(preset?: VSCOPreset): Float32Array {
    const arr = new Float32Array(24);
    if (!preset?.hsl) return arr;
    HSL_CHANNELS.forEach((ch, idx) => {
      const v = preset.hsl?.[ch.key];
      if (v) {
        arr[idx * 3 + 0] = (v.h ?? 0) / 100;
        arr[idx * 3 + 1] = (v.s ?? 0) / 100;
        arr[idx * 3 + 2] = (v.l ?? 0) / 100;
      }
    });
    return arr;
  }

  public render(
    state: EditState,
    options?: {
      maxDim?: number;
      showOriginal?: boolean;
      compareSplit?: number; // -1 disabled, 0..1 split
    }
  ) {
    const gl = this.gl;
    const { width, height } = this.getOutputDimensions(state, options?.maxDim);

    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }

    // Update user curve LUT if changed
    const userSig = JSON.stringify(state.curves);
    if (userSig !== this.lastUserCurveSig) {
      this.lastUserCurveSig = userSig;
      const data = buildCurveLUTTexture(state.curves);
      gl.bindTexture(gl.TEXTURE_2D, this.userCurveTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    }

    // Update preset curve LUT if preset changed
    const preset = state.presetId ? VSCO_PRESET_MAP.get(state.presetId) : undefined;
    const presetKey = preset?.id ?? '__none__';
    if (presetKey !== this.lastPresetCurveId) {
      this.lastPresetCurveId = presetKey;
      const data = buildCurveLUTTexture(preset?.curves ?? {});
      gl.bindTexture(gl.TEXTURE_2D, this.presetCurveTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    }

    gl.viewport(0, 0, width, height);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);

    // Bind textures
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.imageTex);
    gl.uniform1i(this.uniforms.u_image, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.userCurveTex);
    gl.uniform1i(this.uniforms.u_userCurve, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.presetCurveTex);
    gl.uniform1i(this.uniforms.u_presetCurve, 2);

    // Geometry uniforms
    gl.uniform2f(this.uniforms.u_srcSize, this.srcWidth, this.srcHeight);
    gl.uniform2f(this.uniforms.u_outSize, width, height);
    gl.uniform4f(
      this.uniforms.u_cropRect,
      state.crop.x,
      state.crop.y,
      state.crop.width,
      state.crop.height
    );
    const rotSteps = ((((state.crop.rotate90 % 360) + 360) % 360) / 90) | 0;
    gl.uniform1i(this.uniforms.u_rotate90, rotSteps);
    gl.uniform1f(this.uniforms.u_straighten, (state.crop.straighten * Math.PI) / 180);
    gl.uniform2f(
      this.uniforms.u_flip,
      state.crop.flipH ? -1.0 : 1.0,
      state.crop.flipV ? -1.0 : 1.0
    );
    gl.uniform1f(this.uniforms.u_compareSplit, options?.compareSplit ?? -1);
    gl.uniform1i(this.uniforms.u_showOriginal, options?.showOriginal ? 1 : 0);

    // User RAW & Tone uniforms
    gl.uniform1f(this.uniforms.u_exposure, state.exposure);
    gl.uniform1f(this.uniforms.u_contrast, state.contrast / 100);
    gl.uniform1f(this.uniforms.u_highlights, state.highlights / 100);
    gl.uniform1f(this.uniforms.u_shadows, state.shadows / 100);
    gl.uniform1f(this.uniforms.u_whites, state.whites / 100);
    gl.uniform1f(this.uniforms.u_blacks, state.blacks / 100);
    gl.uniform1f(this.uniforms.u_temperature, state.temperature / 100);
    gl.uniform1f(this.uniforms.u_tint, state.tint / 100);
    gl.uniform1f(this.uniforms.u_vibrance, state.vibrance / 100);
    gl.uniform1f(this.uniforms.u_saturation, state.saturation / 100);
    gl.uniform1f(this.uniforms.u_skinTone, state.skinTone / 6);
    gl.uniform1f(this.uniforms.u_clarity, state.clarity / 100);
    gl.uniform1f(this.uniforms.u_dehaze, state.dehaze / 100);
    gl.uniform1f(this.uniforms.u_sharpen, state.sharpen / 100);

    gl.uniform3fv(this.uniforms.u_userHsl, this.packHSL(state.hsl));
    gl.uniform4f(
      this.uniforms.u_userSplit,
      state.splitTone.shadowHue / 360,
      state.splitTone.shadowSat / 100,
      state.splitTone.highlightHue / 360,
      state.splitTone.highlightSat / 100
    );
    gl.uniform1f(this.uniforms.u_userSplitBalance, state.splitTone.balance / 100);

    gl.uniform1f(this.uniforms.u_fade, state.fade / 100);
    gl.uniform1f(this.uniforms.u_grainAmount, state.grainAmount / 100);
    gl.uniform1f(this.uniforms.u_grainSize, state.grainSize / 100);
    gl.uniform1f(this.uniforms.u_grainRoughness, state.grainRoughness / 100);
    gl.uniform1f(this.uniforms.u_halation, state.halation / 100);
    gl.uniform1f(this.uniforms.u_vignetteAmount, state.vignetteAmount / 100);
    gl.uniform1f(this.uniforms.u_vignetteMidpoint, state.vignetteMidpoint / 100);
    gl.uniform1f(this.uniforms.u_vignetteFeather, state.vignetteFeather / 100);

    // Preset uniforms
    const pStrength = preset ? Math.max(0, Math.min(1, state.presetStrength / 12)) : 0;
    gl.uniform1f(this.uniforms.u_presetStrength, pStrength);
    gl.uniform1f(this.uniforms.u_presetCharacter, state.presetCharacter / 6);
    gl.uniform1f(this.uniforms.u_presetWarmth, state.presetWarmth / 6);
    gl.uniform1f(this.uniforms.u_pExposure, preset?.exposure ?? 0);
    gl.uniform1f(this.uniforms.u_pContrast, (preset?.contrast ?? 0) / 100);
    gl.uniform1f(this.uniforms.u_pHighlights, (preset?.highlights ?? 0) / 100);
    gl.uniform1f(this.uniforms.u_pShadows, (preset?.shadows ?? 0) / 100);
    gl.uniform1f(this.uniforms.u_pWhites, (preset?.whites ?? 0) / 100);
    gl.uniform1f(this.uniforms.u_pBlacks, (preset?.blacks ?? 0) / 100);
    gl.uniform1f(this.uniforms.u_pTemperature, (preset?.temperature ?? 0) / 100);
    gl.uniform1f(this.uniforms.u_pTint, (preset?.tint ?? 0) / 100);
    gl.uniform1f(this.uniforms.u_pSaturation, (preset?.saturation ?? 0) / 100);
    gl.uniform1f(this.uniforms.u_pVibrance, (preset?.vibrance ?? 0) / 100);
    gl.uniform1f(this.uniforms.u_pClarity, (preset?.clarity ?? 0) / 100);
    gl.uniform1f(this.uniforms.u_pFade, (preset?.fade ?? 0) / 100);
    gl.uniform1f(this.uniforms.u_pGrain, (preset?.grain ?? 0) / 100);
    gl.uniform1f(this.uniforms.u_pVignette, (preset?.vignette ?? 0) / 100);
    gl.uniform1f(this.uniforms.u_pHalation, (preset?.halation ?? 0) / 100);

    // Transpose row-major matrix for WebGL column-major mat3
    if (preset?.colorMatrix) {
      const m = preset.colorMatrix;
      gl.uniformMatrix3fv(
        this.uniforms.u_pColorMatrix,
        false,
        new Float32Array([m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]])
      );
    } else {
      gl.uniformMatrix3fv(this.uniforms.u_pColorMatrix, false, IDENTITY_MATRIX);
    }

    gl.uniform3fv(this.uniforms.u_pHsl, this.packPresetHSL(preset));
    gl.uniform4f(
      this.uniforms.u_pSplit,
      (preset?.splitTone?.shadowHue ?? 0) / 360,
      (preset?.splitTone?.shadowSat ?? 0) / 100,
      (preset?.splitTone?.highlightHue ?? 0) / 360,
      (preset?.splitTone?.highlightSat ?? 0) / 100
    );
    gl.uniform1f(
      this.uniforms.u_pSplitBalance,
      (preset?.splitTone?.balance ?? 0) / 100
    );

    if (preset?.monochrome) {
      gl.uniform1i(this.uniforms.u_pIsMono, 1);
      gl.uniform3f(
        this.uniforms.u_pMonoWeights,
        preset.monochrome.r,
        preset.monochrome.g,
        preset.monochrome.b
      );
      const t = preset.monochrome.seleniumTint ?? [1, 1, 1];
      gl.uniform3f(this.uniforms.u_pMonoTint, t[0], t[1], t[2]);
    } else {
      gl.uniform1i(this.uniforms.u_pIsMono, 0);
      gl.uniform3f(this.uniforms.u_pMonoWeights, 0.33, 0.34, 0.33);
      gl.uniform3f(this.uniforms.u_pMonoTint, 1, 1, 1);
    }

    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.bindVertexArray(null);
  }

  public computeHistogram(): HistogramData {
    this.histCtx.drawImage(this.canvas, 0, 0, 128, 128);
    const { data } = this.histCtx.getImageData(0, 0, 128, 128);
    const r = new Uint32Array(256);
    const g = new Uint32Array(256);
    const b = new Uint32Array(256);
    const l = new Uint32Array(256);

    for (let i = 0; i < data.length; i += 4) {
      const rv = data[i];
      const gv = data[i + 1];
      const bv = data[i + 2];
      const lv = Math.min(255, Math.round(0.2126 * rv + 0.7152 * gv + 0.0722 * bv));
      r[rv]++;
      g[gv]++;
      b[bv]++;
      l[lv]++;
    }

    // Ignore extreme bins 0 and 255 when normalizing height so clipped spikes don't flatten histogram
    let max = 1;
    for (let i = 4; i < 252; i++) {
      if (r[i] > max) max = r[i];
      if (g[i] > max) max = g[i];
      if (b[i] > max) max = b[i];
      if (l[i] > max) max = l[i];
    }
    return { r, g, b, l, max };
  }

  public async exportImage(
    state: EditState,
    format: 'image/jpeg' | 'image/png' | 'image/webp',
    quality: number,
    maxDim?: number,
    border?: BorderStyle
  ): Promise<Blob> {
    // Render full resolution on a temporary offscreen WebGL canvas to avoid disrupting live viewport
    const exportCanvas = document.createElement('canvas');
    const tempEngine = new WebGLPhotoEngine(exportCanvas);
    // Copy current texture by drawing from our live source? Better: caller passes source or we render directly here!
    tempEngine.destroy();

    // Render directly at target resolution on this engine, capture with optional border, then caller re-renders preview
    this.render(state, { maxDim, showOriginal: false, compareSplit: -1 });
    const borderStyle = border ?? state.border;

    let finalCanvas: HTMLCanvasElement = this.canvas;
    if (borderStyle !== 'none') {
      const w = this.canvas.width;
      const h = this.canvas.height;
      const pad = Math.round(Math.min(w, h) * 0.055);
      const bottomPad = borderStyle === 'polaroid' ? Math.round(pad * 3.2) : pad;
      const framed = document.createElement('canvas');
      framed.width = w + pad * 2;
      framed.height = h + pad + bottomPad;
      const ctx = framed.getContext('2d')!;
      ctx.fillStyle =
        borderStyle === 'black'
          ? '#0b0b0c'
          : borderStyle === 'cream'
          ? '#f3ede2'
          : '#fafafa';
      ctx.fillRect(0, 0, framed.width, framed.height);
      ctx.drawImage(this.canvas, pad, pad);
      finalCanvas = framed;
    }

    return new Promise((resolve, reject) => {
      finalCanvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error('Failed to encode exported image'));
        },
        format,
        quality
      );
    });
  }

  public destroy() {
    const gl = this.gl;
    gl.deleteTexture(this.imageTex);
    gl.deleteTexture(this.userCurveTex);
    gl.deleteTexture(this.presetCurveTex);
    gl.deleteVertexArray(this.vao);
    gl.deleteProgram(this.program);
  }
}

/**
 * Generates live thumbnails of the user's photo through every VSCO preset
 * using a dedicated lightweight 120px WebGL2 canvas (~35ms for all 36 presets).
 */
export function generatePresetThumbnails(
  source: HTMLCanvasElement | ImageBitmap,
  presetIds: (string | null)[],
  baseState: EditState
): Record<string, string> {
  const thumbCanvas = document.createElement('canvas');
  const engine = new WebGLPhotoEngine(thumbCanvas);
  engine.setImage(source);

  // Center-crop square thumbnail
  const aspect = source.width / Math.max(1, source.height);
  const cropRect =
    aspect > 1
      ? { x: (1 - 1 / aspect) / 2, y: 0, width: 1 / aspect, height: 1 }
      : { x: 0, y: (1 - aspect) / 2, width: 1, height: aspect };

  const cleanBase: EditState = {
    ...baseState,
    exposure: 0,
    contrast: 0,
    highlights: 0,
    shadows: 0,
    whites: 0,
    blacks: 0,
    temperature: 0,
    tint: 0,
    vibrance: 0,
    saturation: 0,
    skinTone: 0,
    clarity: 0,
    dehaze: 0,
    sharpen: 0,
    fade: 0,
    grainAmount: 0,
    halation: 0,
    vignetteAmount: 0,
    presetStrength: 12,
    presetCharacter: 0,
    presetWarmth: 0,
    crop: {
      aspect: '1:1',
      rotate90: 0,
      straighten: 0,
      flipH: false,
      flipV: false,
      ...cropRect,
    },
  };

  const results: Record<string, string> = {};
  for (const id of presetIds) {
    engine.render(
      { ...cleanBase, presetId: id },
      { maxDim: 112, showOriginal: false, compareSplit: -1 }
    );
    results[id ?? 'original'] = thumbCanvas.toDataURL('image/jpeg', 0.78);
  }

  engine.destroy();
  return results;
}
