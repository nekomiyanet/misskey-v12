import { EntityRepository, Repository } from 'typeorm';
import { Page } from '@/models/entities/page.js';
import { Packed } from '@/misc/schema.js';
import { Users, DriveFiles, PageLikes } from '../index.js';
import { awaitAll } from '@/prelude/await-all.js';
import { DriveFile } from '@/models/entities/drive-file.js';
import { User } from '@/models/entities/user.js';
import { MAX_PAGE_BLOCKS, MAX_PAGE_BLOCK_DEPTH } from '@/const.js';

@EntityRepository(Page)
export class PageRepository extends Repository<Page> {
	public async pack(
		src: Page['id'] | Page,
		me?: { id: User['id'] } | null | undefined,
	): Promise<Packed<'Page'>> {
		const meId = me ? me.id : null;
		const page = typeof src === 'object' ? src : await this.findOneOrFail(src);

		const attachedFiles: Promise<DriveFile | undefined>[] = [];
		let visitedBlocks = 0;
		let truncated = false;

		const legacyInputs: any[] = [];

		const collectFile = (xs: any[], depth = 1) => {
			if (!Array.isArray(xs) || xs.length === 0) return;

			if (depth > MAX_PAGE_BLOCK_DEPTH) {
				truncated = true;
				return;
			}

			for (const x of xs) {
				if (visitedBlocks >= MAX_PAGE_BLOCKS) {
					truncated = true;
					return;
				}

				visitedBlocks++;

				if (x == null || typeof x !== 'object' || Array.isArray(x)) continue;

				if (x.type === 'image') {
					attachedFiles.push(DriveFiles.findOne({
						id: x.fileId,
						userId: page.userId,
					}));
				}

				if (x.type === 'input' && (x.inputType === 'text' || x.inputType === 'number')) {
					legacyInputs.push(x);
				}

				if (Array.isArray(x.children)) {
					collectFile(x.children, depth + 1);
				}

				if (truncated) return;
			}
		};

		collectFile(page.content);

		// 後方互換性のため
		// 走査が最後まで完了した場合のみ変換・保存する
		if (legacyInputs.length > 0 && !truncated) {
			for (const x of legacyInputs) {
				if (x.inputType === 'text') {
					x.type = 'textInput';
				}

				if (x.inputType === 'number') {
					x.type = 'numberInput';
					if (x.default) x.default = parseInt(x.default, 10);
				}
			}

			this.update(page.id, {
				content: page.content,
			});
		}

		return await awaitAll({
			id: page.id,
			createdAt: page.createdAt.toISOString(),
			updatedAt: page.updatedAt.toISOString(),
			userId: page.userId,
			user: Users.pack(page.user || page.userId, me), // { detail: true } すると無限ループするので注意
			content: page.content,
			variables: page.variables,
			title: page.title,
			name: page.name,
			summary: page.summary,
			hideTitleWhenPinned: page.hideTitleWhenPinned,
			alignCenter: page.alignCenter,
			font: page.font,
			script: page.script,
			eyeCatchingImageId: page.eyeCatchingImageId,
			eyeCatchingImage: page.eyeCatchingImageId ? await DriveFiles.pack(page.eyeCatchingImageId) : null,
			attachedFiles: DriveFiles.packMany(await Promise.all(attachedFiles)),
			likedCount: page.likedCount,
			isLiked: meId ? await PageLikes.findOne({ pageId: page.id, userId: meId }).then(x => x != null) : undefined,
		});
	}

	public packMany(
		pages: Page[],
		me?: { id: User['id'] } | null | undefined,
	) {
		return Promise.all(pages.map(x => this.pack(x, me)));
	}
}
