import { GetObjectCommand, PutObjectCommand, S3Client, type S3ClientConfig } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { FeedbackId, Media, MediaStorage, ProjectScope } from "@clickvox/core";

const LINK_LIFETIME_S = 300;

/** By default the SDK would sign the checksum of an empty body into upload links, and AWS would refuse the file. */
export const s3Client = (config: S3ClientConfig): S3Client =>
  new S3Client({ ...config, requestChecksumCalculation: "WHEN_REQUIRED" });

/** Works with any S3 compatible bucket (AWS, Cloudflare R2, Railway, MinIO). The bucket stays private. */
export function s3Media(client: S3Client, bucket: string): MediaStorage {
  const target = (scope: ProjectScope, id: FeedbackId, media: Media) => ({
    Bucket: bucket,
    Key: `projects/${scope.projectId}/${id}/${media.id}`,
  });
  return {
    uploadUrl: (scope, id, media, sizeBytes) =>
      getSignedUrl(
        client,
        new PutObjectCommand({ ...target(scope, id, media), ContentType: media.contentType, ContentLength: sizeBytes }),
        // Signed headers: the link accepts this type and this size, nothing else.
        { expiresIn: LINK_LIFETIME_S, signableHeaders: new Set(["content-type", "content-length", "host"]) },
      ),
    downloadUrl: (scope, id, media) =>
      getSignedUrl(client, new GetObjectCommand({ ...target(scope, id, media), ResponseContentType: media.contentType }), {
        expiresIn: LINK_LIFETIME_S,
      }),
  };
}
