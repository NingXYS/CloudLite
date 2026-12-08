use rand::Rng;

use crate::models::{PlayMode, Track};

#[derive(Debug, Default)]
pub struct PlayQueue {
    pub items: Vec<Track>,
    pub current_index: Option<usize>,
    pub mode: PlayMode,
}

impl PlayQueue {
    pub fn current(&self) -> Option<&Track> {
        self.current_index.and_then(|i| self.items.get(i))
    }

    pub fn replace_and_select(&mut self, tracks: Vec<Track>, start_index: usize) -> Option<&Track> {
        self.items = tracks;
        if self.items.is_empty() {
            self.current_index = None;
        } else {
            self.current_index = Some(start_index.min(self.items.len() - 1));
        }
        self.current()
    }

    pub fn insert_next_and_select(&mut self, track: Track) -> usize {
        let insert_idx = match self.current_index {
            Some(idx) if idx + 1 <= self.items.len() => idx + 1,
            _ => self.items.len(),
        };
        self.items.insert(insert_idx, track);
        self.current_index = Some(insert_idx);
        insert_idx
    }

    pub fn enqueue_next(&mut self, track: Track) {
        let insert_idx = match self.current_index {
            Some(idx) if idx + 1 <= self.items.len() => idx + 1,
            _ => self.items.len(),
        };
        self.items.insert(insert_idx, track);
        if self.current_index.is_none() {
            self.current_index = Some(0);
        }
    }

    pub fn enqueue_tail(&mut self, track: Track) {
        self.items.push(track);
        if self.current_index.is_none() {
            self.current_index = Some(0);
        }
    }

    pub fn remove_at(&mut self, index: usize) -> bool {
        if index >= self.items.len() {
            return false;
        }
        self.items.remove(index);
        let removed_current = self.current_index == Some(index);
        if self.items.is_empty() {
            self.current_index = None;
        } else if let Some(cur) = self.current_index {
            if index < cur {
                self.current_index = Some(cur - 1);
            } else if removed_current {
                self.current_index = Some(cur.min(self.items.len() - 1));
            }
        }
        removed_current
    }

    pub fn clear(&mut self) {
        self.items.clear();
        self.current_index = None;
    }

    pub fn next_index(&self, manual: bool) -> Option<usize> {
        if self.items.is_empty() {
            return None;
        }
        let len = self.items.len();
        let cur = self.current_index.unwrap_or(0);
        match self.mode {
            PlayMode::RepeatOne if !manual => Some(cur),
            PlayMode::Sequence | PlayMode::RepeatOne => Some((cur + 1) % len),
            PlayMode::Shuffle => {
                if len == 1 {
                    Some(0)
                } else {
                    let mut rng = rand::thread_rng();
                    let mut next = rng.gen_range(0..len);
                    while next == cur {
                        next = rng.gen_range(0..len);
                    }
                    Some(next)
                }
            }
        }
    }

    pub fn prev_index(&self) -> Option<usize> {
        if self.items.is_empty() {
            return None;
        }
        let len = self.items.len();
        let cur = self.current_index.unwrap_or(0);
        Some(if cur == 0 { len - 1 } else { cur - 1 })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mock_track(id: u64) -> Track {
        Track {
            id,
            name: format!("Track {id}"),
            artists: vec!["Artist".into()],
            artist_ids: vec![],
            album: "Album".into(),
            album_id: None,
            cover_url: String::new(),
            duration_ms: 180_000,
            fee: 0,
            available: true,
            max_quality: None,
        }
    }

    #[test]
    fn test_queue_sequence_and_remove() {
        let mut q = PlayQueue::default();
        q.replace_and_select(vec![mock_track(1), mock_track(2), mock_track(3)], 1);
        assert_eq!(q.current().unwrap().id, 2);
        assert_eq!(q.next_index(false), Some(2));
        assert_eq!(q.prev_index(), Some(0));

        // 移除前面的曲目，current_index 应前移
        let removed_cur = q.remove_at(0);
        assert!(!removed_cur);
        assert_eq!(q.current().unwrap().id, 2);
        assert_eq!(q.current_index, Some(0));

        q.mode = PlayMode::RepeatOne;
        assert_eq!(q.next_index(false), Some(0));
        assert_eq!(q.next_index(true), Some(1));
    }
}
