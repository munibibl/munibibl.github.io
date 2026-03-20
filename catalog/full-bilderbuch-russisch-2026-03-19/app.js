(function () {
  const data = window.CATALOG_DATA;
  const coverManifest = window.CATALOG_COVERS || {};
  const coverCacheManifest = window.CATALOG_COVER_CACHE || {};
  const publisherManifest = window.CATALOG_PUBLISHERS || { publishers: [] };
  const cardsRoot = document.getElementById('cards');
  const emptyState = document.getElementById('empty-state');
  const searchInput = document.getElementById('search-input');
  const publisherSelect = document.getElementById('publisher-select');
  const summary = document.getElementById('results-summary');
  const totalCount = document.getElementById('total-count');
  const availableCount = document.getElementById('available-count');
  const checkedOutCount = document.getElementById('checkedout-count');
  const filterButtons = Array.from(document.querySelectorAll('[data-filter]'));

  const state = {
    search: '',
    availability: 'all',
    publisher: 'all',
  };

  const normalizedBooks = data.books.map((book) => {
    const liveStatus = String(book.status || '').toLowerCase();
    const availabilityState =
      liveStatus.includes('nicht verfügbar') || liveStatus.includes('ausgeliehen')
        ? 'checked_out'
        : liveStatus.includes('verfügbar')
          ? 'available'
          : book.holdings.some((holding) => holding.availability.toLowerCase().includes('verfügbar'))
            ? 'available'
            : 'checked_out';
    const publication = parsePublication(book.publication);
    const extractedCyrillicTitle = extractCyrillicTitle(book.otherTitles);
    const cyrillicTitle = book.cyrillicTitle || extractedCyrillicTitle;
    const displayTitle = book.displayTitle || cyrillicTitle || book.title;
    const cover = mergeCoverWithCache(book, coverManifest[book.datensatznummer] || null);
    const hasVisibleQueueMarker = Boolean(String(book.queueMarker || '').trim());
    const freeOrderCandidate =
      availabilityState === 'checked_out' &&
      String(book.orderableStatus || '').toLowerCase().includes('bestellbar') &&
      !hasVisibleQueueMarker;

    return {
      ...book,
      availabilityState,
      cover,
      cyrillicTitle,
      displayTitle,
      transliteratedTitle: book.title,
      publicationPlace: publication.place,
      publicationYear: publication.year || book.year,
      publisherRaw: publication.publisher,
      publisher: normalizePublisher(publication.publisher),
      freeOrderCandidate,
      hasVisibleQueueMarker,
      primaryBranch: book.holdings[0]?.library || '',
      primaryAvailability: book.holdings[0]?.availability || '',
      statusSummary: summarizeStatus(book.status, book.holdings[0]?.availability || ''),
      searchable: [
        displayTitle,
        book.title,
        book.author,
        book.titleLine,
        book.otherTitles,
        book.publication,
        publication.publisher,
        book.isbn,
        book.series,
        ...book.holdings.map((holding) => holding.library),
      ]
        .join(' ')
        .toLowerCase(),
    };
  });

  const totals = {
    total: normalizedBooks.length,
    available: normalizedBooks.filter((book) => book.availabilityState === 'available').length,
    checkedOut: normalizedBooks.filter((book) => book.availabilityState === 'checked_out').length,
    freeOrderCandidate: normalizedBooks.filter((book) => book.freeOrderCandidate).length,
  };

  totalCount.textContent = String(totals.total);
  availableCount.textContent = String(totals.available);
  checkedOutCount.textContent = String(totals.checkedOut);
  hydratePublisherFilter();

  filterButtons.forEach((button) => {
    button.addEventListener('click', () => {
      state.availability = button.dataset.filter || 'all';
      filterButtons.forEach((entry) => entry.classList.toggle('is-active', entry === button));
      render();
    });
  });

  searchInput.addEventListener('input', (event) => {
    state.search = event.target.value.trim().toLowerCase();
    render();
  });

  publisherSelect.addEventListener('change', (event) => {
    state.publisher = event.target.value;
    render();
  });

  function render() {
    const filteredBooks = normalizedBooks.filter(matchesFilters);
    cardsRoot.innerHTML = filteredBooks.map(renderCard).join('');
    hydrateCoverImages();
    emptyState.hidden = filteredBooks.length > 0;

    const label =
      state.availability === 'all'
        ? 'всем книгам'
        : state.availability === 'available'
          ? 'книгам в наличии'
          : state.availability === 'free_order_candidate'
            ? 'недоступным книгам без видимой очереди'
            : 'выданным книгам';
    const publisherLabel =
      state.publisher === 'all' ? 'всем издательствам' : `издательству ${publisherSelect.selectedOptions[0]?.textContent || state.publisher}`;
    const heuristicNote =
      state.availability === 'free_order_candidate'
        ? ' Эвристика: книга сейчас недоступна, но в анонимном режиме виден маркер bestellbar и не найден явный индикатор очереди.'
        : '';
    summary.textContent = `Показано ${filteredBooks.length} из ${normalizedBooks.length}; фильтр по ${label} и ${publisherLabel}. Снимок каталога: ${data.source.capturedOn}.${heuristicNote}`;

    cardsRoot.querySelectorAll('.toggle-button').forEach((button) => {
      button.addEventListener('click', () => toggleDetails(button.dataset.target));
    });
  }

  function matchesFilters(book) {
    if (state.availability !== 'all' && book.availabilityState !== state.availability) {
      if (state.availability !== 'free_order_candidate') {
        return false;
      }
    }

    if (state.availability === 'free_order_candidate' && !book.freeOrderCandidate) {
      return false;
    }

    if (state.publisher !== 'all' && book.publisher !== state.publisher) {
      return false;
    }

    if (!state.search) {
      return true;
    }

    return book.searchable.includes(state.search);
  }

  function renderCard(book) {
    const badgeLabel = book.availabilityState === 'available' ? 'В наличии' : 'На руках';
    const detailId = `details-${book.datensatznummer}`;
    const publicationMeta = [book.publicationYear, book.medium, book.primaryBranch].filter(Boolean).join(' · ');
    const tags = [book.publisher, publicationMeta, book.shelf, book.language, book.isbn].filter(Boolean);
    const orderableHint = book.freeOrderCandidate
      ? '<span class="book-tag">bestellbar · без видимой очереди</span>'
      : book.orderableStatus
        ? `<span class="book-tag">${escapeHtml(book.orderableStatus)}</span>`
        : '';
    const coverSource = buildCoverSource(book.cover);
    const coverMarkup = coverSource
      ? `<img
            class="cover-image"
            alt="Обложка: ${escapeHtml(book.displayTitle)}"
            src="${escapeAttribute(coverSource)}"
            data-fallback-title="${escapeAttribute(book.displayTitle)}"
            decoding="async"
          />`
      : `<div class="cover-fallback">${escapeHtml(book.displayTitle)}</div>`;

    return `
      <article class="book-card">
        <div class="cover-wrap">
          ${coverMarkup}
        </div>

        <div class="book-content">
          <div class="book-topline">
            <span class="book-order">#${book.ordinal}</span>
            <span class="availability-badge ${book.availabilityState}">${badgeLabel}</span>
          </div>

          <p class="book-original">${escapeHtml(book.displayTitle)}</p>
          <p class="book-author">${escapeHtml(book.author || inferAuthor(book.titleLine, book.title))}</p>
          <p class="book-publication">${escapeHtml(book.publication)}</p>
          <p class="book-summary">${escapeHtml(book.statusSummary)}</p>

          <div class="book-meta">
            ${tags.map((tag) => `<span class="book-tag">${escapeHtml(tag)}</span>`).join('')}
            ${orderableHint}
          </div>

          <div class="book-actions">
            <a class="book-link primary" href="${escapeAttribute(book.permalink)}" target="_blank" rel="noreferrer">Открыть в библиотеке</a>
            <button class="toggle-button" type="button" data-target="${detailId}">Детали</button>
          </div>
        </div>

        <section class="book-details" id="${detailId}" hidden>
          <div class="detail-grid">
            ${renderDetailCard('Кириллическое название', book.displayTitle)}
            ${renderDetailCard('Транслитерация', book.transliteratedTitle)}
            ${renderDetailCard('Издательство', book.publisher || '—')}
            ${renderDetailCard('Каталожный id', book.datensatznummer)}
            ${renderDetailCard('AK id', book.ak)}
            ${renderDetailCard('ISBN', book.isbn)}
            ${renderDetailCard('Серия', book.series || '—')}
            ${renderDetailCard('Рубрика', book.category)}
            ${renderDetailCard('Systematik', book.systematik)}
            ${renderDetailCard('Заказ / резерв', book.orderableStatus || 'не видно в анонимном режиме')}
            ${renderDetailCard('Маркер очереди', book.queueMarker || 'не найден в анонимном режиме')}
            ${renderDetailCard('Формат', book.format)}
            ${renderDetailCard('Примечания', book.notes)}
            ${renderDetailCard('Источник обложки', book.cover?.provider || 'не найден')}
            ${renderDetailCard('Локальный cache', book.cover?.localRelativePath || 'не сохранен')}
            ${renderDetailCard('Другие названия', book.otherTitles)}
          </div>

          <div class="holdings">
            <h3>Экземпляры</h3>
            ${book.holdings.map(renderHoldingCard).join('')}
          </div>
        </section>
      </article>
    `;
  }

  function renderDetailCard(label, value) {
    return `
      <div class="detail-card">
        <p class="detail-label">${escapeHtml(label)}</p>
        <p class="detail-value">${escapeHtml(value)}</p>
      </div>
    `;
  }

  function buildCoverSource(cover) {
    const localUrl = String(cover?.localUrl || '').trim();

    if (localUrl) {
      return appendAssetVersion(localUrl, cover?.cachedAt || cover?.cacheKey || '');
    }

    return String(cover?.imageUrl || '').trim();
  }

  function appendAssetVersion(url, version) {
    const rawUrl = String(url || '').trim();
    const rawVersion = String(version || '').trim();

    if (!rawUrl || !rawVersion) {
      return rawUrl;
    }

    const separator = rawUrl.includes('?') ? '&' : '?';
    return `${rawUrl}${separator}v=${encodeURIComponent(rawVersion)}`;
  }

  function renderHoldingCard(holding) {
    const stateClass = holding.availability.toLowerCase().includes('verfügbar')
      ? 'available'
      : 'checked_out';

    return `
      <div class="holding-card">
        <div class="holding-title">
          <strong>${escapeHtml(holding.library)}</strong>
          <span class="availability-badge ${stateClass}">${escapeHtml(holding.availability)}</span>
        </div>
        <div class="holding-grid">
          <span class="holding-pill">${escapeHtml(holding.location)}</span>
          <span class="holding-pill">${escapeHtml(holding.signature)}</span>
          <span class="holding-pill">${escapeHtml(holding.loan)}</span>
        </div>
      </div>
    `;
  }

  function summarizeStatus(status, primaryAvailability) {
    const liveStatus = String(status || '').trim();
    const holdingStatus = String(primaryAvailability || '').trim();

    if (/nicht verfügbar|ausgeliehen/i.test(liveStatus)) {
      return /ausgeliehen|fällig/i.test(holdingStatus) ? holdingStatus : liveStatus;
    }

    if (/verfügbar/i.test(liveStatus)) {
      return /verfügbar/i.test(holdingStatus) ? holdingStatus : liveStatus;
    }

    return holdingStatus || liveStatus || 'Status не указан';
  }

  function toggleDetails(targetId) {
    const details = document.getElementById(targetId);
    if (!details) return;
    details.hidden = !details.hidden;
  }

  function extractCyrillicTitle(otherTitles) {
    if (!otherTitles) return '';
    const cleaned = otherTitles.replace(/Übersetzungstitel:\s*/gi, '').trim();
    const segments = cleaned
      .split(/\s+[A-Za-z][A-Za-z0-9 .,:;!?()"'/-]{2,}/g)
      .map((segment) => segment.replace(/\s+/g, ' ').trim())
      .filter((segment) => /[\u0400-\u04FF]/u.test(segment))
      .map((segment) => segment.replace(/\s+\d+$/u, '').trim());
    return segments[0] || '';
  }

  function inferAuthor(titleLine, title) {
    if (!titleLine) return 'Автор не указан';
    if (!titleLine.includes('/')) return 'Автор не указан';
    return titleLine.replace(title, '').replace('/', '').trim() || 'Автор не указан';
  }

  function parsePublication(publication) {
    const [place = '', rest = ''] = (publication || '').split(/\s*:\s*/, 2);
    const match = (rest || '').match(/^(.*?)(?:,\s*(\d{4}))?$/);
    return {
      place: place.trim(),
      publisher: (match?.[1] || '').trim(),
      year: (match?.[2] || '').trim(),
    };
  }

  function normalizeIsbn(isbn) {
    return String(isbn || '').replace(/[^0-9Xx]/g, '').toUpperCase();
  }

  function findCachedCover(book) {
    const byDatensatznummer = coverCacheManifest.byDatensatznummer || {};
    const byAk = coverCacheManifest.byAk || {};
    const byIsbn = coverCacheManifest.byIsbn || {};
    const entries = coverCacheManifest.entries || {};
    const cacheKey =
      byDatensatznummer[String(book.datensatznummer || '')] ||
      byAk[String(book.ak || '')] ||
      byIsbn[normalizeIsbn(book.isbn)] ||
      '';

    return cacheKey ? { ...(entries[cacheKey] || {}), cacheKey } : null;
  }

  function mergeCoverWithCache(book, cover) {
    const cached = findCachedCover(book);

    if (!cover && !cached) {
      return null;
    }

    return {
      ...(cover || {}),
      ...(cached
        ? {
            localRelativePath: cached.localRelativePath || '',
            localUrl: cached.localUrl || '',
            cacheKey: cached.cacheKey || '',
            cachedAt: cached.cachedAt || '',
            cachedMimeType: cached.mimeType || '',
            cachedFileSize: cached.fileSize || 0,
            provider: (cover && cover.provider) || cached.provider || '',
            imageUrl: (cover && cover.imageUrl) || cached.imageUrl || '',
            productUrl: (cover && cover.productUrl) || cached.productUrl || '',
          }
        : {}),
    };
  }

  function normalizePublisher(publisher) {
    const cleanedPublisher = String(publisher || '')
      .replace(/,\s*\[\d{4}\]\s*$/u, '')
      .trim();
    const aliases = {
      "Al'pina deti": "Al'pina Deti",
      "Al'pina Deti": "Al'pina Deti",
      eksmodetstvo: 'Eksmodetstvo',
    };
    return aliases[cleanedPublisher] || cleanedPublisher || 'Неизвестное издательство';
  }

  function hydratePublisherFilter() {
    const seen = new Set();
    const publishers = (publisherManifest.publishers || [])
      .map((entry) => entry.publisher)
      .filter(Boolean);

    publishers.forEach((publisher) => {
      if (seen.has(publisher)) return;
      seen.add(publisher);
      const option = document.createElement('option');
      option.value = publisher;
      option.textContent = publisher;
      publisherSelect.append(option);
    });
  }

  function escapeHtml(value) {
    return String(value)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }

  function escapeAttribute(value) {
    return escapeHtml(value);
  }

  function hydrateCoverImages() {
    cardsRoot.querySelectorAll('.cover-image').forEach((image) => {
      if (image.dataset.hydrated === 'true') {
        return;
      }

      image.dataset.hydrated = 'true';
      const validate = () => {
        if (!image.naturalWidth || !image.naturalHeight || isPlaceholderCoverUrl(image.currentSrc || image.src || '')) {
          replaceBrokenCover(image);
        }
      };

      image.addEventListener('error', () => replaceBrokenCover(image), { once: true });
      image.addEventListener('load', validate, { once: true });

      if (image.complete) {
        queueMicrotask(validate);
      }
    });
  }

  function isPlaceholderCoverUrl(url) {
    return /(image[-_ ]?not[-_ ]?available|notavailable|no[-_ ]?cover|placeholder)/i.test(String(url || ''));
  }

  function replaceBrokenCover(image) {
    if (!image?.parentElement || image.dataset.replaced === 'true') {
      return;
    }

    image.dataset.replaced = 'true';
    image.parentElement.innerHTML = `<div class="cover-fallback">${escapeHtml(image.dataset.fallbackTitle || image.alt || 'Обложка не найдена')}</div>`;
  }

  render();
})();
