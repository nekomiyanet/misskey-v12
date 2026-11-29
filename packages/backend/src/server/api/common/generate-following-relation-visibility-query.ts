import { User } from '@/models/entities/user.js';
import { Followings, UserProfiles } from '@/models/index.js';
import { Brackets, SelectQueryBuilder } from 'typeorm';
/**
 * フォロー関係 (following テーブルの行) を、一覧の持ち主の公開範囲設定に従って閲覧者に開示してよいものだけに絞り込む。
 * - `followers`: フォロイーのフォロワー一覧として扱い、フォロイーの followersVisibility で判定する (users/followers と同一基準)
 * - `following`: フォロワーのフォロー一覧として扱い、フォロワーの followingVisibility で判定する (users/following と同一基準)
 * Misskey v12の段階では followersVisibility と followingVisibility を分けていないので ffVisibility で判定する
 * モデレーターによる例外は呼び出し元で扱う。
 */
@bindThis
export function generateFollowingRelationVisibilityQuery(q: SelectQueryBuilder<any>, list: 'followers' | 'following', me?: { id: User['id'] } | null): void {
    const alias = q.alias;
    const ownerColumn = list === 'followers' ? `${alias}.followeeId` : `${alias}.followerId`;
    const visibilityColumn = 'ownerProfile.ffVisibility';

    q.innerJoin(UserProfiles.metadata.targetName, 'ownerProfile', `ownerProfile.userId = ${ownerColumn}`);

    if (me == null) {
        q.andWhere(`${visibilityColumn} = 'public'`);
        return;
    }

    const meFollowingQuery = Followings.createQueryBuilder('meFollowing')
        .select('meFollowing.followeeId')
        .where('meFollowing.followerId = :meId', { meId: me.id });

    q.andWhere(new Brackets(qb => {
        qb
            // 公開されている
            .where(`${visibilityColumn} = 'public'`)
            // または 自分自身の一覧
            .orWhere(`${ownerColumn} = :meId`, { meId: me.id })
            // または フォロワー限定で、自分が持ち主をフォローしている
            .orWhere(new Brackets(qb => {
                qb
                    .where(`${visibilityColumn} = 'followers'`)
                    .andWhere(`${ownerColumn} IN (${ meFollowingQuery.getQuery() })`);
            }));
    }));

    q.setParameters(meFollowingQuery.getParameters());
}