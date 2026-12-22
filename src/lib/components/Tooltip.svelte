<script lang='ts'>
  import { onMount } from 'svelte';

  export let text = '';
  export let pos: 'top' | 'bottom' | 'left' | 'right' = 'top';
  export let floating = false;
  export let wrap = false;
  let show = false;

  // Escape scrollable toolbars and transformed ancestors.
  function placeTooltip(node: HTMLElement) {
    if (!floating) return;
    document.body.appendChild(node);
    const anchor = element.getBoundingClientRect();
    const { width, height } = node.getBoundingClientRect();
    // Read the toolbar's container-query override from the original anchor.
    const side = getComputedStyle(element).getPropertyValue('--floating-tooltip-position').trim() || pos;
    const above = anchor.top - height - 8;
    const below = anchor.bottom + 8;
    const preferBelow = side === 'bottom' && below + height <= window.innerHeight - 4;
    Object.assign(node.style, {
      position: 'fixed',
      inset: 'auto',
      transform: 'none',
      zIndex: '10000',
      left: Math.max(4, Math.min(anchor.left + (anchor.width - width) / 2, window.innerWidth - width - 4)) + 'px',
      top: (preferBelow || above < 4 ? below : above) + 'px'
    });
    const dismiss = () => (show = false);
    window.addEventListener('scroll', dismiss, true);
    window.addEventListener('resize', dismiss);
    return {
      destroy() {
        window.removeEventListener('scroll', dismiss, true);
        window.removeEventListener('resize', dismiss);
        node.remove();
      }
    };
  }
  let element: any;

  onMount(() => {
    const onEnter = () => (show = true);
    const onLeave = () => (show = false);
    // Dismiss on click: activating a toggle reshuffles the layout and can
    // move the button out from under the cursor, so mouseleave may never
    // fire and the tooltip would stay stuck until the next hover.
    const onClick = () => (show = false);
    element.addEventListener('mouseenter', onEnter);
    element.addEventListener('mouseleave', onLeave);
    element.addEventListener('click', onClick);
    return () => {
      element.removeEventListener('mouseenter', onEnter);
      element.removeEventListener('mouseleave', onLeave);
      element.removeEventListener('click', onClick);
    };
  });
</script>

<div class="tooltip-container" bind:this={element}>
  <slot />
  {#if show}
    <div class="tooltip-box" class:wrap use:placeTooltip
      class:showtop={pos === 'top'}
      class:showbottom={pos === 'bottom'}
      class:showleft={pos === 'left'}
      class:showright={pos === 'right'}
    >{text}</div>
  {/if}
</div>

<style>
  .tooltip-container {
    position: relative;
    display: inline-block;
  }
  .tooltip-box.showtop {
    bottom: 125%; /* Position above the element */
    left: 50%;
    transform: translateX(-50%);
  }
  .tooltip-box.showbottom {
    top: 125%; /* Position below the element */
    left: 50%;
    transform: translateX(-50%);
  }
  .tooltip-box.showleft {
    right: 125%; /* Position to the left of the element */
    top: 50%;
    transform: translateY(-50%);
  }
  .tooltip-box.showright {
    left: 125%; /* Position to the right of the element */
    top: 50%;
    transform: translateY(-50%);
  }
  .tooltip-box {
    position: absolute;
    background-color: #333;
    color: white;
    padding: 6px 12px;
    border-radius: 4px;
    white-space: nowrap;
    z-index: 10;
  }
  .tooltip-box.wrap {
    width: max-content;
    max-width: min(280px, calc(100vw - 16px));
    box-sizing: border-box;
    white-space: normal;
    font-size: 14px;
    line-height: 1.4;
    pointer-events: none;
  }
</style>
