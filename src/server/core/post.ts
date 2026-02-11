import { reddit } from '@devvit/web/server';

export const createPost = async () => {
  const today = new Date().toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
  return await reddit.submitCustomPost({
    title: `tragedeigh — ${today}`,
  });
};
