function youtubeId(url) {
  try {
    const parsed = new URL(url);
    if (parsed.hostname === 'youtu.be') return parsed.pathname.slice(1).split('/')[0];
    if (parsed.hostname.includes('youtube.com')) return parsed.searchParams.get('v') || parsed.pathname.split('/embed/')[1]?.split('/')[0] || '';
  } catch {}
  return '';
}

function vimeoId(url) {
  try {
    const parsed = new URL(url);
    if (!parsed.hostname.includes('vimeo.com')) return '';
    return parsed.pathname.split('/').filter(Boolean).findLast((part) => /^\d+$/.test(part)) || '';
  } catch {}
  return '';
}

async function loadLaunchVideo() {
  const video = document.querySelector('#launch-video');
  const embed = document.querySelector('#launch-embed');
  const empty = document.querySelector('#launch-media-empty');
  if (!video || !embed || !empty) return;

  try {
    const response = await fetch('/lancamento-config.json', { cache: 'no-store' });
    const { videoUrl = '' } = await response.json();
    if (!videoUrl) return;

    const youtube = youtubeId(videoUrl);
    const vimeo = vimeoId(videoUrl);
    if (youtube || vimeo) {
      embed.src = youtube
        ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(youtube)}?autoplay=1&mute=1&loop=1&playlist=${encodeURIComponent(youtube)}&rel=0`
        : `https://player.vimeo.com/video/${encodeURIComponent(vimeo)}?autoplay=1&muted=1&loop=1`;
      embed.hidden = false;
    } else {
      video.src = videoUrl;
      video.hidden = false;
      video.play().catch(() => {});
    }
    empty.hidden = true;
  } catch {
    empty.hidden = false;
  }
}

function showOwnerError() {
  const error = document.querySelector('[data-owner-error]');
  if (error && new URLSearchParams(location.search).get('erro') === '1') error.hidden = false;
}

loadLaunchVideo();
showOwnerError();
