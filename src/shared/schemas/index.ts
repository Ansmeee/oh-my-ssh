import { z } from 'zod';

const HOSTNAME_RE =
  /^(?=.{1,253}$)(?!-)[A-Za-z0-9-]{1,63}(?<!-)(\.(?!-)[A-Za-z0-9-]{1,63}(?<!-))*$/;
const IPV4_RE =
  /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const IPV6_RE =
  /^((?:[A-Fa-f0-9]{1,4}:){7}[A-Fa-f0-9]{1,4}|(?:[A-Fa-f0-9]{1,4}:){1,7}:|(?:[A-Fa-f0-9]{1,4}:){1,6}:[A-Fa-f0-9]{1,4}|(?:[A-Fa-f0-9]{1,4}:){1,5}(?::[A-Fa-f0-9]{1,4}){1,2}|(?:[A-Fa-f0-9]{1,4}:){1,4}(?::[A-Fa-f0-9]{1,4}){1,3}|(?:[A-Fa-f0-9]{1,4}:){1,3}(?::[A-Fa-f0-9]{1,4}){1,4}|(?:[A-Fa-f0-9]{1,4}:){1,2}(?::[A-Fa-f0-9]{1,4}){1,5}|[A-Fa-f0-9]{1,4}:(?::[A-Fa-f0-9]{1,4}){1,6}|:(?::[A-Fa-f0-9]{1,4}){1,7}|::)$/;

export const PortSchema = z.number().int().min(1).max(65535);

export const HostAddressSchema = z
  .string()
  .trim()
  .min(1)
  .max(253)
  .refine((value) => !value.startsWith('-'), '地址不能以 - 开头')
  .refine((value) => !/[\s/@\\]/.test(value), '地址包含非法字符')
  .refine(
    (value) => IPV4_RE.test(value) || IPV6_RE.test(value) || HOSTNAME_RE.test(value) || value === 'localhost',
    '地址格式无效',
  );

export const UsernameSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine((value) => !value.startsWith('-'), '用户名不能以 - 开头')
  .refine((value) => /^[A-Za-z0-9._-]+$/.test(value), '用户名格式无效');

export const UuidSchema = z.string().uuid();

export const PrivateKeyPathSchema = z
  .string()
  .trim()
  .min(1)
  .max(4096)
  .refine((value) => !value.includes('\0'), '私钥路径无效');

const HostBaseSchema = {
  name: z.string().trim().min(1).max(100),
  host: HostAddressSchema,
  port: PortSchema.default(22),
  username: UsernameSchema,
};

export const HostCreateSchema = z.discriminatedUnion('authType', [
  z.object({
    ...HostBaseSchema,
    authType: z.literal('private_key'),
    privateKeyPath: PrivateKeyPathSchema,
    passphrase: z.string().max(1024).optional(),
  }),
  z.object({
    ...HostBaseSchema,
    authType: z.literal('password'),
    password: z.string().min(1).max(1024),
  }),
]);

export const HostUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    host: HostAddressSchema.optional(),
    port: PortSchema.optional(),
    username: UsernameSchema.optional(),
    authType: z.enum(['private_key', 'password']).optional(),
    privateKeyPath: PrivateKeyPathSchema.optional().nullable(),
    passphrase: z.string().max(1024).optional().nullable(),
    password: z.string().max(1024).optional().nullable(),
  })
  .strict();

export const TunnelLocalSchema = z.object({
  type: z.literal('local'),
  name: z.string().trim().min(1).max(100),
  hostId: UuidSchema,
  localHost: HostAddressSchema,
  localPort: PortSchema,
  remoteHost: HostAddressSchema,
  remotePort: PortSchema,
  autoReconnect: z.boolean(),
  enabled: z.boolean(),
});

export const TunnelRemoteSchema = z.object({
  type: z.literal('remote'),
  name: z.string().trim().min(1).max(100),
  hostId: UuidSchema,
  localHost: HostAddressSchema,
  localPort: PortSchema,
  remoteHost: HostAddressSchema,
  remotePort: PortSchema,
  autoReconnect: z.boolean(),
  enabled: z.boolean(),
});

export const TunnelDynamicSchema = z.object({
  type: z.literal('dynamic'),
  name: z.string().trim().min(1).max(100),
  hostId: UuidSchema,
  localHost: HostAddressSchema,
  localPort: PortSchema,
  autoReconnect: z.boolean(),
  enabled: z.boolean(),
});

export const TunnelCreateSchema = z.discriminatedUnion('type', [
  TunnelLocalSchema,
  TunnelRemoteSchema,
  TunnelDynamicSchema,
]);

export const TunnelUpdateSchema = z
  .object({
    type: z.enum(['local', 'remote', 'dynamic']).optional(),
    name: z.string().trim().min(1).max(100).optional(),
    hostId: UuidSchema.optional(),
    localHost: HostAddressSchema.optional(),
    localPort: PortSchema.optional(),
    remoteHost: HostAddressSchema.optional().nullable(),
    remotePort: PortSchema.optional().nullable(),
    autoReconnect: z.boolean().optional(),
    enabled: z.boolean().optional(),
  })
  .strict();

export const IdSchema = z.object({
  id: UuidSchema,
});

export const LogQuerySchema = z
  .object({
    level: z.enum(['debug', 'info', 'warn', 'error']).optional(),
    keyword: z.string().trim().max(200).optional(),
    limit: z.number().int().min(1).max(1000).optional(),
  })
  .optional();

export const SettingsUpdateSchema = z
  .object({
    sshPath: z.string().trim().max(4096).optional(),
    logLevel: z.enum(['debug', 'info', 'warn', 'error']).optional(),
    logRetentionDays: z.number().int().min(1).max(365).optional(),
  })
  .strict();

export const HostKeyConfirmSchema = z.object({
  hostId: UuidSchema,
});

export function isLoopbackHost(host: string): boolean {
  const value = host.trim().toLowerCase();
  return value === '127.0.0.1' || value === '::1' || value === 'localhost';
}

export function formatZodError(error: z.ZodError): string {
  return error.issues.map((issue) => issue.message).join('；') || '参数校验失败';
}
