const galleryPath = /^(?:\/$|\/(?:grid|full)(?:\/|$))/;

export const isShuffleRefreshPath = (pathname: string) => galleryPath.test(pathname);
